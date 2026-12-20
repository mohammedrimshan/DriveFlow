import { Types, type HydratedDocument } from "mongoose";

import { BaseRepository } from "../../../../infrastructure/database/repositories/base.repository.js";
import { getMongoSession, requireMongoTransactionSession } from "../../../../infrastructure/database/mongodb/mongo-transaction-context.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";

import { ErrorMessage, MasterDataType } from "../../../../shared/constants/enums/index.js";
import { ValidationError } from "../../../../shared/errors/index.js";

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
import type { IVehicleClassReference, IVehicleClassReferenceRepository } from "../../domain/repositories/vehicle-class-reference.repository.interface.js";

const referenceProjection = { _id: 1, code: 1, name: 1, type: 1, isActive: 1 } as const;

interface StoredVehicleClassReference {
  _id: unknown;
  code: unknown;
  name: unknown;
  type: unknown;
  isActive: unknown;
  referenceFence?: unknown;
}

function toVehicleClassReference(record: StoredVehicleClassReference): IVehicleClassReference {
  if (!(record._id instanceof Types.ObjectId) ||
    record.type !== MasterDataType.VEHICLE_CLASS || record.isActive !== true ||
    typeof record.code !== "string" || record.code.trim() !== record.code || record.code.length > 50 || !/^[A-Z0-9_-]+$/.test(record.code) ||
    typeof record.name !== "string" || !record.name || record.name.trim() !== record.name || record.name.length > 150) {
    throw new ValidationError();
  }
  return { id: record._id.toHexString(), code: record.code, name: record.name,
    type: record.type, isActive: record.isActive };
}

function normalizeReferenceIds(ids: readonly string[]): string[] {
  if (!Array.isArray(ids) || ids.length === 0) throw new ValidationError();
  const normalized = Array.from(ids, (id) => {
    if (typeof id !== "string" || id.length !== 24 || !/^[a-fA-F0-9]{24}$/.test(id)) throw new ValidationError(ErrorMessage.INVALID_ID);
    return id.toLowerCase();
  });
  if (new Set(normalized).size !== normalized.length) throw new ValidationError();
  return normalized;
}

function checkedReferenceFence(record: StoredVehicleClassReference): number | undefined {
  if (!Object.hasOwn(record, "referenceFence")) return undefined;
  const value = record.referenceFence;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value >= Number.MAX_SAFE_INTEGER) {
    throw new ValidationError();
  }
  return value;
}

export class MasterDataRepository
  extends BaseRepository<
    IMasterDataModel,
    IMasterData,
    CreateMasterData
  >
  implements IMasterDataRepository, IVehicleClassReferenceRepository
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

  async listActiveVehicleClasses(): Promise<readonly IVehicleClassReference[]> {
    getMongoSession(undefined, this.model.db);
    const records = await this.model.aggregate<StoredVehicleClassReference>([
      { $match: { type: MasterDataType.VEHICLE_CLASS, isActive: true,
        $expr: { $and: [{ $eq: ["$type", MasterDataType.VEHICLE_CLASS] }, { $eq: ["$isActive", true] }] } } },
      { $sort: { sortOrder: 1, name: 1, _id: 1 } },
      { $project: referenceProjection },
    ]).exec();
    return records.map(toVehicleClassReference);
  }

  async fenceActiveVehicleClasses(ids: readonly string[], context: ITransactionContext):
    Promise<readonly IVehicleClassReference[]> {
    const session = requireMongoTransactionSession(context, this.model.db);
    const normalized = normalizeReferenceIds(ids);
    // Read raw projected values to distinguish missing legacy counters from malformed stored values.
    const records = await this.model.aggregate<StoredVehicleClassReference>([
      { $match: { _id: { $in: normalized.map((id) => new Types.ObjectId(id)) } } },
      { $project: { ...referenceProjection, referenceFence: 1 } },
    ]).session(session).exec();
    const validated = new Map(records.map((record) => {
      const reference = toVehicleClassReference(record);
      return [reference.id, { reference, fence: checkedReferenceFence(record) }] as const;
    }));
    const requested = normalized.map((id) => {
      const entry = validated.get(id);
      if (!entry) throw new ValidationError(ErrorMessage.MASTER_DATA_NOT_FOUND);
      return entry;
    });

    // Validate every reference before writing. Acquire document writes in a consistent ID order.
    // The caller must let any failure escape its transaction callback to abort earlier writes.
    for (const entry of [...requested].sort((left, right) => left.reference.id.localeCompare(right.reference.id))) {
      const id = entry.reference.id;
      const result = await this.model.updateOne({
        _id: new Types.ObjectId(id),
        type: MasterDataType.VEHICLE_CLASS,
        isActive: true,
        referenceFence: entry.fence === undefined ? { $exists: false } : entry.fence,
      }, { $inc: { referenceFence: 1 } }, { session, timestamps: false }).exec();
      if (result.matchedCount !== 1 || result.modifiedCount !== 1) {
        throw new ValidationError(ErrorMessage.INVALID_REQUEST);
      }
    }
    return requested.map(({ reference }) => reference);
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
