import {
  ErrorMessage,
  ErrorCode,
  HttpStatusCode,
} from "../../../../shared/constants/enums/index.js";

import {
  AppError,
  ValidationError,
} from "../../../../shared/errors/index.js";

import type { IMasterDataRepository } from "../../domain/repositories/master-data.repository.interface.js";

import type { IUpdateMasterDataStatusDTO } from "../dto/master-data-request.dto.js";

import type { IMasterDataResponseDTO } from "../dto/master-data-response.dto.js";

import { MasterDataResponseMapper } from "../mappers/master-data-response.mapper.js";

export class UpdateMasterDataStatusUseCase {
  constructor(
    private readonly masterDataRepository: IMasterDataRepository,
  ) {}

  async execute(
    data: IUpdateMasterDataStatusDTO,
  ): Promise<IMasterDataResponseDTO> {
    if (!/^[a-fA-F0-9]{24}$/.test(data.id)) {
      throw new ValidationError(
        ErrorMessage.INVALID_ID,
      );
    }

    if (typeof data.isActive !== "boolean") {
      throw new ValidationError(
        ErrorMessage.VALIDATION_FAILED,
      );
    }

    const updatedMasterData =
      await this.masterDataRepository.updateStatus(
        data.id,
        data.isActive,
      );

    if (!updatedMasterData) {
      throw new AppError(
        ErrorMessage.MASTER_DATA_NOT_FOUND,
        HttpStatusCode.NOT_FOUND,
        ErrorCode.MASTER_DATA_NOT_FOUND,
      );
    }

    return MasterDataResponseMapper.toResponseDTO(
      updatedMasterData,
    );
  }
}