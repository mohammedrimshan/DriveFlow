import type { HydratedDocument } from "mongoose";

import type { ILocation } from "../../domain/entities/location.entity.js";

import type { ILocationModel } from "../models/location.model.js";

export class LocationMapper {
  static toEntity(
    document: HydratedDocument<ILocationModel>,
  ): ILocation {
    return {
      id: document._id.toString(),
      type: document.type,
      code: document.code,
      name: document.name,

      parentId: document.parentId
        ? document.parentId.toString()
        : null,

      source: document.source,
      isActive: document.isActive,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
    };
  }
}