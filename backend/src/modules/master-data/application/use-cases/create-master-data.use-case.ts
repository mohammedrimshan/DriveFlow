import {
  MasterDataType,
  ErrorMessage,
} from "../../../../shared/constants/enums/index.js";

import {
  ConflictError,
  ValidationError,
} from "../../../../shared/errors/index.js";

import type { IMasterDataRepository } from "../../domain/repositories/master-data.repository.interface.js";

import type { ICreateMasterDataDTO } from "../dto/master-data-request.dto.js";

import type { IMasterDataResponseDTO } from "../dto/master-data-response.dto.js";

import { MasterDataResponseMapper } from "../mappers/master-data-response.mapper.js";

export class CreateMasterDataUseCase {
  constructor(
    private readonly masterDataRepository: IMasterDataRepository,
  ) {}

  async execute(
    data: ICreateMasterDataDTO,
  ): Promise<IMasterDataResponseDTO> {
    if (!Object.values(MasterDataType).includes(data.type)) {
      throw new ValidationError(
        ErrorMessage.INVALID_MASTER_DATA_TYPE,
      );
    }

    const code = data.code.trim().toUpperCase();
    const name = data.name.trim();
    const description = data.description?.trim() || null;
    const sortOrder = data.sortOrder ?? 0;
    const isActive = data.isActive ?? true;

    if (
      !code ||
      code.length > 50 ||
      !/^[A-Z0-9_-]+$/.test(code)
    ) {
      throw new ValidationError(
        ErrorMessage.INVALID_MASTER_DATA_CODE,
      );
    }

    if (!name || name.length > 150) {
      throw new ValidationError(
        ErrorMessage.VALIDATION_FAILED,
      );
    }

    if (description && description.length > 500) {
      throw new ValidationError(
        ErrorMessage.VALIDATION_FAILED,
      );
    }

    if (!Number.isInteger(sortOrder) || sortOrder < 0) {
      throw new ValidationError(
        ErrorMessage.INVALID_SORT_ORDER,
      );
    }

    const existingMasterData =
      await this.masterDataRepository.findByCode(
        data.type,
        code,
      );

    if (existingMasterData) {
      throw new ConflictError(
        ErrorMessage.MASTER_DATA_ALREADY_EXISTS,
      );
    }

    const masterData =
      await this.masterDataRepository.create({
        type: data.type,
        code,
        name,
        description,
        sortOrder,
        isActive,
      });

    return MasterDataResponseMapper.toResponseDTO(
      masterData,
    );
  }
}