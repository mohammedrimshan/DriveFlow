import { setTimeout as sleep } from "node:timers/promises";

import { LGD_API_CONFIG } from "../../constants/lgd.constants.js";

import { lgdVillageApiResponseSchema } from "./lgd.schemas.js";

import type {
  ILgdApiResponse,
  ILgdVillageRecord,
} from "./lgd.types.js";

class LgdRetryableError extends Error {
  constructor(
    message: string,
    public readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = "LgdRetryableError";
  }
}

export class LgdApiFetcher {
  private readonly apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey.trim();

    if (!this.apiKey) {
      throw new Error("LGD API key is required");
    }
  }

  async fetchVillagesByState(
    stateName: string,
    stateCode: string
  ): Promise<ILgdVillageRecord[]> {
    const normalizedStateName = stateName.trim();
    const normalizedStateCode = stateCode.trim();

    if (!normalizedStateName) {
      throw new Error("LGD state name is required");
    }

    if (!/^[0-9]+$/.test(normalizedStateCode)) {
      throw new Error("Invalid LGD state code");
    }

    const villages: ILgdVillageRecord[] = [];
    const villageCodes = new Set<string>();

    let offset = 0;
    let expectedTotal: number | null = null;

    while (true) {
      const page = await this.fetchPageWithRetry(
        normalizedStateName,
        offset
      );

      if (page.offset !== offset) {
        throw new Error(
          `LGD pagination offset mismatch for ${normalizedStateName}`
        );
      }

      if (expectedTotal === null) {
        expectedTotal = page.total;
      } else if (page.total !== expectedTotal) {
        throw new Error(
          `LGD dataset total changed during fetching for ${normalizedStateName}`
        );
      }

      if (page.count === 0) {
        if (offset !== expectedTotal) {
          throw new Error(
            `LGD returned an incomplete dataset for ${normalizedStateName}`
          );
        }

        break;
      }

      for (const village of page.records) {
        if (village.stateCode !== normalizedStateCode) {
          throw new Error(
            `Unexpected state code for village ${village.villageCode}`
          );
        }

        if (villageCodes.has(village.villageCode)) {
          throw new Error(
            `Duplicate LGD village code: ${village.villageCode}`
          );
        }

        villageCodes.add(village.villageCode);
        villages.push(village);
      }

      offset += page.count;

      if (offset === expectedTotal) {
        break;
      }

      if (offset > expectedTotal) {
        throw new Error(
          `LGD pagination exceeded expected total for ${normalizedStateName}`
        );
      }
    }

    if (villages.length !== expectedTotal) {
      throw new Error(
        `LGD village count mismatch for ${normalizedStateName}`
      );
    }

    return villages;
  }

  private async fetchPageWithRetry(
    stateName: string,
    offset: number
  ): Promise<ILgdApiResponse<ILgdVillageRecord>> {
    for (
      let attempt = 0;
      attempt <= LGD_API_CONFIG.MAX_RETRIES;
      attempt++
    ) {
      try {
        return await this.fetchPage(stateName, offset);
      } catch (error) {
        if (!(error instanceof LgdRetryableError)) {
          throw error;
        }

        if (attempt === LGD_API_CONFIG.MAX_RETRIES) {
          throw new Error(
            `LGD request failed after ${attempt + 1} attempts ` +
              `for ${stateName} at offset ${offset}: ${error.message}`
          );
        }

        const backoff =
          LGD_API_CONFIG.RETRY_DELAY_MS * 2 ** attempt;

        const delay = Math.max(
          backoff,
          error.retryAfterMs ?? 0
        );

        await sleep(delay);
      }
    }

    throw new Error("LGD retry execution failed");
  }

  private async fetchPage(
    stateName: string,
    offset: number
  ): Promise<ILgdApiResponse<ILgdVillageRecord>> {
    const url = new URL(
      `${LGD_API_CONFIG.BASE_URL}/${LGD_API_CONFIG.VILLAGES_RESOURCE_ID}`
    );

    url.searchParams.set("api-key", this.apiKey);
    url.searchParams.set("format", "json");
    url.searchParams.set("offset", String(offset));

    url.searchParams.set(
      "limit",
      String(LGD_API_CONFIG.PAGE_SIZE)
    );

    url.searchParams.set(
      "filters[stateNameEnglish]",
      stateName
    );

    let response: Response;

    try {
      response = await fetch(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(
          LGD_API_CONFIG.TIMEOUT_MS
        ),
        redirect: "error",
      });
    } catch {
      throw new LgdRetryableError(
        "LGD network request failed or timed out"
      );
    }

    if (!response.ok) {
      const status = response.status;

      const retryAfterMs = this.parseRetryAfter(
        response.headers.get("Retry-After")
      );

      await response.body?.cancel().catch(() => undefined);

      if (
        status === 408 ||
        status === 429 ||
        (status >= 500 && status <= 599)
      ) {
        throw new LgdRetryableError(
          `LGD returned HTTP ${status}`,
          retryAfterMs
        );
      }

      throw new Error(
        `LGD request rejected with HTTP ${status}`
      );
    }

    let payload: unknown;

    try {
      payload = await response.json();
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw new Error("LGD returned invalid JSON");
      }

      throw new LgdRetryableError(
        "Failed to read LGD response body"
      );
    }

    const result =
      lgdVillageApiResponseSchema.safeParse(payload);

    if (!result.success) {
      const issues = result.error.issues
        .slice(0, 5)
        .map(
          (issue) =>
            `${issue.path.join(".")}: ${issue.code}`
        )
        .join("; ");

      throw new Error(
        `Invalid LGD API response: ${issues}`
      );
    }

    return result.data;
  }

  private parseRetryAfter(
    value: string | null
  ): number | undefined {
    if (!value) {
      return undefined;
    }

    const trimmedValue = value.trim();

    if (/^[0-9]+$/.test(trimmedValue)) {
      const seconds = Number(trimmedValue);

      if (
        Number.isSafeInteger(seconds) &&
        seconds <= 2_147_483
      ) {
        return seconds * 1000;
      }

      throw new Error(
        "LGD Retry-After exceeds supported delay"
      );
    }

    const retryDate = Date.parse(trimmedValue);

    if (Number.isNaN(retryDate)) {
      return undefined;
    }

    const delay = Math.max(
      0,
      retryDate - Date.now()
    );

    if (delay > 2_147_483_647) {
      throw new Error(
        "LGD Retry-After exceeds supported delay"
      );
    }

    return delay;
  }
}