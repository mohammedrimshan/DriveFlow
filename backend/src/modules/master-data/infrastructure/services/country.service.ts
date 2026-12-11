
import { z } from "zod";

import type {
  ICountryData,
  ICountryService,
} from "../../domain/services/country.service.interface.js";

import {
  ErrorCode,
  ErrorMessage,
  HttpStatusCode,
} from "../../../../shared/constants/enums/index.js";

import { AppError } from "../../../../shared/errors/app-error.js";

import { COUNTRY_API_CONFIG } from "../constants/external-api.constants.js";

// External provider response validation

const countryResponseSchema = z.object({
  status: z.literal("OK"),

  "status-code": z.literal(200),

  total: z.number().int().positive(),

  offset: z.literal(0),

  data: z.record(
    z.string().regex(/^[A-Z]{2}$/),
    z.object({
      country: z.string().trim().min(1).max(200),
    }),
  ),
});

export class CountryService implements ICountryService {
  async fetchCountries(): Promise<ICountryData[]> {
    const payload = await this.fetchCountryData();

    const result = countryResponseSchema.safeParse(payload);

    if (!result.success) {
      throw this.createInvalidResponseError();
    }

    const countries: ICountryData[] = Object.entries(
      result.data.data,
    ).map(([code, details]) => ({
      code: code.toUpperCase(),
      name: details.country.trim(),
    }));

    // Prevent empty or incomplete dataset imports

    if (
      countries.length === 0 ||
      countries.length !== result.data.total
    ) {
      throw this.createInvalidResponseError();
    }

    // India is required for DriveFlow's geographical hierarchy

    const hasIndia = countries.some(
      (country) => country.code === "IN",
    );

    if (!hasIndia) {
      throw this.createInvalidResponseError();
    }

    // Return countries in alphabetical order

    return countries.sort((a, b) =>
      a.name.localeCompare(b.name, "en"),
    );
  }

  private async fetchCountryData(): Promise<unknown> {
    let response: Response;

    try {
      response = await fetch(COUNTRY_API_CONFIG.URL, {
        method: "GET",

        headers: {
          Accept: "application/json",
        },

        signal: AbortSignal.timeout(
          COUNTRY_API_CONFIG.TIMEOUT_MS,
        ),
      });
    } catch {
      throw this.createUnavailableError();
    }

    if (!response.ok) {
      throw this.createUnavailableError();
    }

    try {
      return await response.json();
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw this.createInvalidResponseError();
      }

      throw this.createUnavailableError();
    }
  }

  private createUnavailableError(): AppError {
    return new AppError(
      ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE,
      HttpStatusCode.SERVICE_UNAVAILABLE,
      ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE,
    );
  }

  private createInvalidResponseError(): AppError {
    return new AppError(
      ErrorMessage.INVALID_EXTERNAL_RESPONSE,
      HttpStatusCode.BAD_GATEWAY,
      ErrorCode.INVALID_EXTERNAL_RESPONSE,
    );
  }
}
