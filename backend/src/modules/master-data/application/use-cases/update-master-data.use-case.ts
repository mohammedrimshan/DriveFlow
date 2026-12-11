import {
  ErrorMessage,
  ErrorCode,
  HttpStatusCode,
} from "../../../../shared/constants/enums/index.js";

import {
  AppError,
  ValidationError,
} from "../../../../shared/errors/index.js";

import type {
  IMasterDataRepository,
  UpdateMasterData,
} from "../../domain/repositories/master-data.repository.interface.js";

import type { IUpdateMasterDataDTO } from "../dto/master-data-request.dto.js";

import type { IMasterDataResponseDTO } from "../dto/master-data-response.dto.js";

import { MasterDataResponseMapper } from "../mappers/master-data-response.mapper.js";

export class UpdateMasterDataUseCase {
  constructor(
    private readonly masterDataRepository: IMasterDataRepository,
  ) {}

  async execute(
    data: IUpdateMasterDataDTO,
  ): Promise<IMasterDataResponseDTO> {
    if (!/^[a-fA-F0-9]{24}$/.test(data.id)) {
      throw new ValidationError(
        ErrorMessage.INVALID_ID,
      );
    }

    const updateData: UpdateMasterData = {};

    if (data.name !== undefined) {
      const name = data.name.trim();

      if (!name || name.length > 150) {
        throw new ValidationError(
          ErrorMessage.VALIDATION_FAILED,
        );
      }

      updateData.name = name;
    }

    if (data.description !== undefined) {
      const description =
        data.description?.trim() || null;

      if (description && description.length > 500) {
        throw new ValidationError(
          ErrorMessage.VALIDATION_FAILED,
        );
      }

      updateData.description = description;
    }

    if (data.sortOrder !== undefined) {
      if (
        !Number.isInteger(data.sortOrder) ||
        data.sortOrder < 0
      ) {
        throw new ValidationError(
          ErrorMessage.INVALID_SORT_ORDER,
        );
      }

      updateData.sortOrder = data.sortOrder;
    }

    if (Object.keys(updateData).length === 0) {
      throw new ValidationError(
        ErrorMessage.INVALID_REQUEST,
      );
    }

    const updatedMasterData =
      await this.masterDataRepository.update(
        data.id,
        updateData,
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