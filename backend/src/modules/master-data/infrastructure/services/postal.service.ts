import type { IPostalService } from "../../domain/services/postal.service.interface.js";

import type { IPostalDetails } from "../../domain/entities/postal-details.entity.js";

import {
  ErrorCode,
  ErrorMessage,
  HttpStatusCode,
} from "../../../../shared/constants/enums/index.js";

import { AppError } from "../../../../shared/errors/app-error.js";

import { ValidationError } from "../../../../shared/errors/index.js";

import { POSTAL_API_CONFIG } from "../constants/external-api.constants.js";

import { postalResponseSchema } from "../schemas/postal-response.schemas.js";

import { PostalResponseNormalizer } from "../normalizers/postal-response.normalizer.js";

import { PostalCache } from "../cache/postal.cache.js";

export class PostalService implements IPostalService {
  private readonly inFlightRequests =
    new Map<
      string,
      Promise<IPostalDetails | null>
    >();

  constructor(
    private readonly normalizer: PostalResponseNormalizer =
      new PostalResponseNormalizer(),

    private readonly cache: PostalCache =
      new PostalCache(),
  ) {}

  // ==============================
  // Lookup postal details
  // ==============================

  public async lookupPincode(
    pincode: string,
  ): Promise<IPostalDetails | null> {
    const normalizedPincode = pincode.trim();

    if (!/^[1-9][0-9]{5}$/.test(normalizedPincode)) {
      throw new ValidationError(
        ErrorMessage.INVALID_PINCODE,
      );
    }

    // Return cached postal details.

    const cachedResult =
      this.cache.get(normalizedPincode);

    if (cachedResult) {
      return cachedResult;
    }

    // Reuse an existing pending request.

    const pendingRequest =
      this.inFlightRequests.get(
        normalizedPincode,
      );

    if (pendingRequest) {
      const result = await pendingRequest;

      return structuredClone(result);
    }

    // Create a new external lookup.

    const request = this.fetchAndNormalize(
      normalizedPincode,
    );

    this.inFlightRequests.set(
      normalizedPincode,
      request,
    );

    try {
      const result = await request;

      return structuredClone(result);
    } finally {
      this.inFlightRequests.delete(
        normalizedPincode,
      );
    }
  }

  // ==============================
  // Fetch, validate and cache
  // ==============================

  private async fetchAndNormalize(
    pincode: string,
  ): Promise<IPostalDetails | null> {
    const payload =
      await this.fetchPostalData(pincode);

    const result =
      postalResponseSchema.safeParse(payload);

    if (!result.success) {
      throw this.createInvalidResponseError();
    }

    const postalDetails =
      this.normalizer.normalize(
        result.data,
        pincode,
      );

    // Cache successful results only.

    if (postalDetails) {
      this.cache.set(pincode, postalDetails);
    }

    return postalDetails;
  }

  // ==============================
  // Fetch external postal data
  // ==============================

  private async fetchPostalData(
    pincode: string,
  ): Promise<unknown> {
    const url =
      `${POSTAL_API_CONFIG.BASE_URL}/${pincode}`;

    let response: Response;

    try {
      response = await fetch(url, {
        method: "GET",

        headers: {
          Accept: "application/json",
        },

        signal: AbortSignal.timeout(
          POSTAL_API_CONFIG.TIMEOUT_MS,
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
    } catch (error: unknown) {
      if (error instanceof SyntaxError) {
        throw this.createInvalidResponseError();
      }

      throw this.createUnavailableError();
    }
  }

  // ==============================
  // External service unavailable
  // ==============================

  private createUnavailableError(): AppError {
    return new AppError(
      ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE,
      HttpStatusCode.SERVICE_UNAVAILABLE,
      ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE,
    );
  }

  // ==============================
  // Invalid external response
  // ==============================

  private createInvalidResponseError(): AppError {
    return new AppError(
      ErrorMessage.INVALID_EXTERNAL_RESPONSE,
      HttpStatusCode.BAD_GATEWAY,
      ErrorCode.INVALID_EXTERNAL_RESPONSE,
    );
  }
}