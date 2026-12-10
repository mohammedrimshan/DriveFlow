import { LocationType } from "../../../../shared/constants/enums/index.js";

import type { ILocationRepository } from "../../domain/repositories/location.repository.interface.js";

import type { ILocationResponseDTO } from "../dto/location-response.dto.js";

import { LocationResponseMapper } from "../mappers/location-response.mapper.js";

export class GetCountriesUseCase {
  constructor(
    private readonly locationRepository: ILocationRepository,
  ) {}

  async execute(): Promise<ILocationResponseDTO[]> {
    const countries =
      await this.locationRepository.findActiveByType(
        LocationType.COUNTRY,
      );

    return LocationResponseMapper.toResponseDTOList(
      countries,
    );
  }
}