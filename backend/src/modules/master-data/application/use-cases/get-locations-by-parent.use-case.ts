import {
  LocationType,
  ErrorMessage,
  ErrorCode,
  HttpStatusCode,
} from "../../../../shared/constants/enums/index.js";

import {
  AppError,
  ValidationError,
} from "../../../../shared/errors/index.js";

import type { ILocationRepository } from "../../domain/repositories/location.repository.interface.js";

import type { IGetLocationsByParentDTO } from "../dto/location-request.dto.js";

import type { ILocationResponseDTO } from "../dto/location-response.dto.js";

import { LocationResponseMapper } from "../mappers/location-response.mapper.js";

const ALLOWED_PARENT_TYPES: Partial<
  Record<LocationType, LocationType[]>
> = {
  [LocationType.STATE]: [
    LocationType.COUNTRY,
  ],

  [LocationType.DISTRICT]: [
    LocationType.STATE,
  ],

  [LocationType.SUB_DISTRICT]: [
    LocationType.DISTRICT,
  ],

  [LocationType.VILLAGE]: [
    LocationType.SUB_DISTRICT,
  ],

  // Provisional until official dataset verification.
  [LocationType.TOWN]: [
    LocationType.SUB_DISTRICT,
  ],
};

export class GetLocationsByParentUseCase {
  constructor(
    private readonly locationRepository: ILocationRepository,
  ) {}

  async execute(
    data: IGetLocationsByParentDTO,
  ): Promise<ILocationResponseDTO[]> {
    if (!/^[a-fA-F0-9]{24}$/.test(data.parentId)) {
      throw new ValidationError(
        ErrorMessage.INVALID_ID,
      );
    }

    if (!Object.values(LocationType).includes(data.type)) {
      throw new ValidationError(
        ErrorMessage.INVALID_LOCATION_TYPE,
      );
    }

    const allowedParentTypes =
      ALLOWED_PARENT_TYPES[data.type];

    if (!allowedParentTypes) {
      throw new AppError(
        ErrorMessage.INVALID_LOCATION_HIERARCHY,
        HttpStatusCode.BAD_REQUEST,
        ErrorCode.INVALID_LOCATION_HIERARCHY,
      );
    }

    const parent =
      await this.locationRepository.findById(
        data.parentId,
      );

    if (!parent || !parent.isActive) {
      throw new AppError(
        ErrorMessage.LOCATION_NOT_FOUND,
        HttpStatusCode.NOT_FOUND,
        ErrorCode.LOCATION_NOT_FOUND,
      );
    }

    if (!allowedParentTypes.includes(parent.type)) {
      throw new AppError(
        ErrorMessage.INVALID_LOCATION_HIERARCHY,
        HttpStatusCode.BAD_REQUEST,
        ErrorCode.INVALID_LOCATION_HIERARCHY,
      );
    }

    const locations =
      await this.locationRepository.findActiveByParent(
        parent.id,
        data.type,
      );

    return LocationResponseMapper.toResponseDTOList(
      locations,
    );
  }
}