import {
  MasterDataType,
  ErrorMessage,
} from "../../../../shared/constants/enums/index.js";

import { ValidationError } from "../../../../shared/errors/index.js";

import type {
  IMasterDataRepository,
  IMasterDataFilter,
} from "../../domain/repositories/master-data.repository.interface.js";

import type { IGetMasterDataListDTO } from "../dto/master-data-request.dto.js";

import type { IMasterDataResponseDTO } from "../dto/master-data-response.dto.js";

import { MasterDataResponseMapper } from "../mappers/master-data-response.mapper.js";

export class GetMasterDataListUseCase {
  constructor(
    private readonly masterDataRepository: IMasterDataRepository,
  ) {}

  async execute(
    data: IGetMasterDataListDTO,
  ): Promise<IMasterDataResponseDTO[]> {
    const filter: IMasterDataFilter = {};

    if (data.type !== undefined) {
      if (!Object.values(MasterDataType).includes(data.type)) {
        throw new ValidationError(
          ErrorMessage.INVALID_MASTER_DATA_TYPE,
        );
      }

      filter.type = data.type;
    }

    if (data.isActive !== undefined) {
      filter.isActive = data.isActive;
    }

    const search = data.search?.trim();

    if (search) {
      filter.search = search;
    }

    const masterData =
      await this.masterDataRepository.findAll(filter);

    return MasterDataResponseMapper.toResponseDTOList(
      masterData,
    );
  }
}