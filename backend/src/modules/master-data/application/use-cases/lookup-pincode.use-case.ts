import {
  ErrorMessage,
  ErrorCode,
  HttpStatusCode,
} from "../../../../shared/constants/enums/index.js";

import {
  AppError,
  ValidationError,
} from "../../../../shared/errors/index.js";

import type { IPostalService } from "../../domain/services/postal.service.interface.js";

import type { ILookupPincodeDTO } from "../dto/postal-request.dto.js";

import type { IPostalResponseDTO } from "../dto/postal-response.dto.js";

import { PostalResponseMapper } from "../mappers/postal-response.mapper.js";

export class LookupPincodeUseCase {
  constructor(
    private readonly postalService: IPostalService,
  ) {}

  async execute(
    data: ILookupPincodeDTO,
  ): Promise<IPostalResponseDTO> {
    const pincode = data.pincode.trim();

    if (!/^[1-9][0-9]{5}$/.test(pincode)) {
      throw new ValidationError(
        ErrorMessage.INVALID_PINCODE,
      );
    }

    const postalDetails =
      await this.postalService.lookupPincode(
        pincode,
      );

    if (
      !postalDetails ||
      postalDetails.postOffices.length === 0
    ) {
      throw new AppError(
        ErrorMessage.PINCODE_NOT_FOUND,
        HttpStatusCode.NOT_FOUND,
        ErrorCode.PINCODE_NOT_FOUND,
      );
    }

    return PostalResponseMapper.toResponseDTO(
      postalDetails,
    );
  }
}