import type { IMasterData } from "../../domain/entities/master-data.entity.js";

import type {
  IMasterDataOptionDTO,
  IMasterDataResponseDTO,
} from "../dto/master-data-response.dto.js";

export class MasterDataResponseMapper {
  static toOptionDTO(
    entity: IMasterData,
  ): IMasterDataOptionDTO {
    return {
      id: entity.id,
      code: entity.code,
      name: entity.name,
    };
  }

  static toResponseDTO(
    entity: IMasterData,
  ): IMasterDataResponseDTO {
    return {
      id: entity.id,
      type: entity.type,
      code: entity.code,
      name: entity.name,
      description: entity.description,
      sortOrder: entity.sortOrder,
      isActive: entity.isActive,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
    };
  }

  static toOptionDTOList(
    entities: IMasterData[],
  ): IMasterDataOptionDTO[] {
    return entities.map((entity) =>
      this.toOptionDTO(entity),
    );
  }

  static toResponseDTOList(
    entities: IMasterData[],
  ): IMasterDataResponseDTO[] {
    return entities.map((entity) =>
      this.toResponseDTO(entity),
    );
  }
}