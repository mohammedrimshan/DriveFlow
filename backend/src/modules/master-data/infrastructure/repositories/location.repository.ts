import {
  Types,
  type HydratedDocument,
} from "mongoose";

import { BaseRepository } from "../../../../infrastructure/database/repositories/base.repository.js";
import { getMongoSession } from "../../../../infrastructure/database/mongodb/mongo-transaction-context.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";

import type { LocationType } from "../../../../shared/constants/enums/index.js";

import type { ILocation } from "../../domain/entities/location.entity.js";

import type {
  ILocationRepository,
  CreateLocation,
} from "../../domain/repositories/location.repository.interface.js";

import {
  LocationModel,
  type ILocationModel,
} from "../models/location.model.js";

import { LocationMapper } from "../mappers/location.mapper.js";

export class LocationRepository
  extends BaseRepository<
    ILocationModel,
    ILocation,
    CreateLocation
  >
  implements ILocationRepository
{
  constructor() {
    super(LocationModel);
  }

  protected toEntity(
    document: HydratedDocument<ILocationModel>,
  ): ILocation {
    return LocationMapper.toEntity(document);
  }

  protected toPersistence(
    data: CreateLocation,
  ): Partial<ILocationModel> {
    return {
      type: data.type,
      code: data.code.trim(),
      name: data.name.trim(),

      parentId: data.parentId
        ? new Types.ObjectId(data.parentId)
        : null,

      source: data.source.trim().toUpperCase(),
      isActive: data.isActive,
    };
  }

  async findByCode(
    type: LocationType,
    code: string,
    source: string,
  ): Promise<ILocation | null> {
    const document = await this.model
      .findOne({
        type,
        code: code.trim(),
        source: source.trim().toUpperCase(),
      })
      .exec();

    return document
      ? this.toEntity(document)
      : null;
  }

  async findActiveByType(
    type: LocationType,
  ): Promise<ILocation[]> {
    const documents = await this.model
      .find({
        type,
        isActive: true,
      })
      .sort({
        name: 1,
        _id: 1,
      })
      .exec();

    return documents.map((document) =>
      this.toEntity(document),
    );
  }

  async findActiveByParent(
    parentId: string,
    type: LocationType,
  ): Promise<ILocation[]> {
    const documents = await this.model
      .find({
        parentId: new Types.ObjectId(parentId),
        type,
        isActive: true,
      })
      .sort({
        name: 1,
        _id: 1,
      })
      .exec();

    return documents.map((document) =>
      this.toEntity(document),
    );
  }

  async findByIds(
    ids: string[],
    context?: ITransactionContext,
  ): Promise<ILocation[]> {
    if (ids.length === 0) {
      return [];
    }

    const objectIds = [...new Set(ids)].map(
      (id) => new Types.ObjectId(id),
    );

    const documents = await this.model
      .find({
        _id: {
          $in: objectIds,
        },
      })
      .session(getMongoSession(context, this.model.db)).exec();

    return documents.map((document) =>
      this.toEntity(document),
    );
  }
}
