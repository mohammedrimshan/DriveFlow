import type { HydratedDocument } from "mongoose";

import { BaseRepository } from "../../../../infrastructure/database/repositories/base.repository.js";
import { getMongoSession } from "../../../../infrastructure/database/mongodb/mongo-transaction-context.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";

import type { MasterDataType } from "../../../../shared/constants/enums/index.js";

import type { IMasterData } from "../../domain/entities/master-data.entity.js";

import type {
  IMasterDataRepository,
  IMasterDataFilter,
  CreateMasterData,
  UpdateMasterData,
} from "../../domain/repositories/master-data.repository.interface.js";

import {
  MasterDataModel,
  type IMasterDataModel,
} from "../models/master-data.model.js";

import { MasterDataMapper } from "../mappers/master-data.mapper.js";

export class MasterDataRepository
  extends BaseRepository<
    IMasterDataModel,
    IMasterData,
    CreateMasterData
  >
  implements IMasterDataRepository
{
  constructor() {
    super(MasterDataModel);
  }

  protected toEntity(
    document: HydratedDocument<IMasterDataModel>,
  ): IMasterData {
    return MasterDataMapper.toEntity(document);
  }

  protected toPersistence(
    data: CreateMasterData,
  ): Partial<IMasterDataModel> {
    return {
      type: data.type,
      code: data.code.trim().toUpperCase(),
      name: data.name.trim(),
      description: data.description?.trim() || null,
      sortOrder: data.sortOrder,
      isActive: data.isActive,
    };
  }

  async findByCode(
    type: MasterDataType,
    code: string,
  ): Promise<IMasterData | null> {
    const document = await this.model
      .findOne({
        type,
        code: code.trim().toUpperCase(),
      })
      .exec();

    return document
      ? this.toEntity(document)
      : null;
  }

  override async findById(id: string, context?: ITransactionContext): Promise<IMasterData | null> {
    const document = await this.model.findById(id)
      .session(getMongoSession(context, this.model.db)).exec();
    return document === null ? null : this.toEntity(document);
  }

  async findAll(
    filter: IMasterDataFilter,
  ): Promise<IMasterData[]> {
    const query = this.model.find();

    if (filter.type !== undefined) {
      query.where("type").equals(filter.type);
    }

    if (filter.isActive !== undefined) {
      query.where("isActive").equals(filter.isActive);
    }

    const search = filter.search?.trim();

    if (search) {
      const escapedSearch = search.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&",
      );

      const searchRegex = new RegExp(
        escapedSearch,
        "i",
      );

      query.or([
        { name: searchRegex },
        { code: searchRegex },
      ]);
    }

    const documents = await query
      .sort({
        type: 1,
        sortOrder: 1,
        name: 1,
        _id: 1,
      })
      .exec();

    return documents.map((document) =>
      this.toEntity(document),
    );
  }

  async findActiveByType(
    type: MasterDataType,
  ): Promise<IMasterData[]> {
    const documents = await this.model
      .find({
        type,
        isActive: true,
      })
      .sort({
        sortOrder: 1,
        name: 1,
        _id: 1,
      })
      .exec();

    return documents.map((document) =>
      this.toEntity(document),
    );
  }

  async update(
    id: string,
    data: UpdateMasterData,
  ): Promise<IMasterData | null> {
    const updates: UpdateMasterData = {};

    if (data.name !== undefined) {
      updates.name = data.name.trim();
    }

    if (data.description !== undefined) {
      updates.description =
        data.description?.trim() || null;
    }

    if (data.sortOrder !== undefined) {
      updates.sortOrder = data.sortOrder;
    }

    if (Object.keys(updates).length === 0) {
      return this.findById(id);
    }

    const document = await this.model
      .findByIdAndUpdate(
        id,
        {
          $set: updates,
        },
        {
          returnDocument: "after",
          runValidators: true,
        },
      )
      .exec();

    return document
      ? this.toEntity(document)
      : null;
  }

  async updateStatus(
    id: string,
    isActive: boolean,
  ): Promise<IMasterData | null> {
    const document = await this.model
      .findByIdAndUpdate(
        id,
        {
          $set: {
            isActive,
          },
        },
        {
          returnDocument: "after",
          runValidators: true,
        },
      )
      .exec();

    return document
      ? this.toEntity(document)
      : null;
  }
}
