import type { ILocation } from "../../domain/entities/location.entity.js";

import type { ILocationResponseDTO } from "../dto/location-response.dto.js";

export class LocationResponseMapper {
  static toResponseDTO(
    entity: ILocation,
  ): ILocationResponseDTO {
    return {
      id: entity.id,
      type: entity.type,
      code: entity.code,
      name: entity.name,
      parentId: entity.parentId,
    };
  }

  static toResponseDTOList(
    entities: ILocation[],
  ): ILocationResponseDTO[] {
    return entities.map((entity) =>
      this.toResponseDTO(entity),
    );
  }
}