import type { HydratedDocument } from "mongoose";

import type { IMasterData } from "../../domain/entities/master-data.entity.js";

import type { IMasterDataModel } from "../models/master-data.model.js";

export class MasterDataMapper {
  static toEntity(
    document: HydratedDocument<IMasterDataModel>,
  ): IMasterData {
    return {
      id: document._id.toString(),
      type: document.type,
      code: document.code,
      name: document.name,
      description: document.description,
      sortOrder: document.sortOrder,
      isActive: document.isActive,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
    };
  }
}