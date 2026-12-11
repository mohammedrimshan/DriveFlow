import type {
  IPostalDetails,
  IPostOffice,
} from "../../domain/entities/postal-details.entity.js";

import type {
  IPostalProviderResponse,
  IPostalProviderPostOffice,
} from "../schemas/postal-response.schemas.js";

import {
  ErrorCode,
  ErrorMessage,
  HttpStatusCode,
} from "../../../../shared/constants/enums/index.js";

import { AppError } from "../../../../shared/errors/app-error.js";

export class PostalResponseNormalizer {
  // ==============================
  // Normalize provider response
  // ==============================

  public normalize(
    payload: IPostalProviderResponse,
    requestedPincode: string,
  ): IPostalDetails | null {
    const response = payload[0];

    if (response.Status === "Error") {
      return this.handleErrorResponse(
        response.Message,
      );
    }

    const postOffices = response.PostOffice.map(
      (postOffice) =>
        this.normalizePostOffice(
          postOffice,
          requestedPincode,
        ),
    );

    postOffices.sort((a, b) =>
      a.name.localeCompare(b.name, "en"),
    );

    return {
      pincode: requestedPincode,
      postOffices,
    };
  }

  // ==============================
  // Normalize individual post office
  // ==============================

  private normalizePostOffice(
    postOffice: IPostalProviderPostOffice,
    requestedPincode: string,
  ): IPostOffice {
    if (
      postOffice.Pincode !== requestedPincode
    ) {
      throw this.createInvalidResponseError();
    }

    if (
      postOffice.Country.toLowerCase() !== "india"
    ) {
      throw this.createInvalidResponseError();
    }

    return {
      name: postOffice.Name,
      branchType: postOffice.BranchType,
      deliveryStatus: postOffice.DeliveryStatus,
      district: postOffice.District,
      block: postOffice.Block,
      state: postOffice.State,
      country: "India",
      pincode: postOffice.Pincode,
    };
  }

  // ==============================
  // Handle provider error response
  // ==============================

  private handleErrorResponse(
    message: string,
  ): null {
    const normalizedMessage = message
      .trim()
      .toLowerCase();

    if (
      normalizedMessage === "no records found"
    ) {
      return null;
    }

    throw this.createInvalidResponseError();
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