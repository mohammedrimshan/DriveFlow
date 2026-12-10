import {
  MasterDataType,
  ErrorMessage,
} from "../../../../shared/constants/enums/index.js";

import { ValidationError } from "../../../../shared/errors/index.js";

import type { IMasterDataRepository } from "../../domain/repositories/master-data.repository.interface.js";

import type { IGetMasterDataByTypeDTO } from "../dto/master-data-request.dto.js";

import type { IMasterDataOptionDTO } from "../dto/master-data-response.dto.js";

import { MasterDataResponseMapper } from "../mappers/master-data-response.mapper.js";

export class GetMasterDataByTypeUseCase {
  constructor(
    private readonly masterDataRepository: IMasterDataRepository,
  ) {}

  async execute(
    data: IGetMasterDataByTypeDTO,
  ): Promise<IMasterDataOptionDTO[]> {
    if (!Object.values(MasterDataType).includes(data.type)) {
      throw new ValidationError(
        ErrorMessage.INVALID_MASTER_DATA_TYPE,
      );
    }

    const masterData =
      await this.masterDataRepository.findActiveByType(
        data.type,
      );

    return MasterDataResponseMapper.toOptionDTOList(
      masterData,
    );
  }
}