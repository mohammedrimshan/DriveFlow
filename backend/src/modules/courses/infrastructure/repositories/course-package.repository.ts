import { Types, type ClientSession, type PipelineStage, type QueryFilter, type UpdateQuery } from "mongoose";

import { COURSE_PACKAGE_CONFIG as config } from "../../../../config/course-package.config.js";
import { getMongoSession, requireMongoTransactionSession } from "../../../../infrastructure/database/mongodb/mongo-transaction-context.js";
import { ErrorMessage } from "../../../../shared/constants/enums/index.js";
import { ValidationError } from "../../../../shared/errors/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { CreateCoursePackageInput, ICoursePackage, ISelectableCoursePackage, UpdateCoursePackageInput } from "../../domain/entities/course-package.entity.js";
import type { ICoursePackageListFilter, ICoursePackageMutationCondition, ICoursePackagePage, ICoursePackageRepository, IRegistrationCourseRepository, RegistrationCourseChoice } from "../../domain/repositories/course-package.repository.interface.js";
import {
  copyCourseDate, createCoursePackage, incrementCourseVersion, incrementSubmissionFence, normalizeCourseCode,
  normalizeCoursePackageId, normalizeCourseUpdate, validateCourseBoolean, validateCoursePagination, validateCourseVersion,
  validateCoursePackage, type ICoursePackagePagination,
} from "../../domain/services/course-package-policy.js";
import { CoursePackageMapper, type CoursePackagePersistence, type SelectableCoursePackagePersistence } from "../mappers/course-package.mapper.js";
import { CoursePackageModel, type ICoursePackageModel } from "../models/course-package.model.js";

import { checkTrainingReferences } from "../../domain/services/course-financial-terms.js";

const selectableProjection = {
  _id: 1, code: 1, name: 1, description: 1, vehicleClassIds: 1, includesTheory: 1, version: 1,
} as const;

interface PageFacet<T> {
  items: T[];
  count: { total: number }[];
}

function objectId(value: unknown): Types.ObjectId {
  return new Types.ObjectId(normalizeCoursePackageId(value));
}

function optionalSession(context?: ITransactionContext): ClientSession | null {
  return context === undefined ? getMongoSession(undefined, CoursePackageModel.db)
    : requireMongoTransactionSession(context, CoursePackageModel.db);
}

function checkedPagination(input: ICoursePackagePagination): ICoursePackagePagination {
  if (!input || typeof input !== "object") throw new ValidationError();
  const validated = validateCoursePagination(input.page, input.limit);
  if (input.page !== validated.page || input.limit !== validated.limit || input.offset !== validated.offset) throw new ValidationError();
  return validated;
}

export class CoursePackageRepository implements ICoursePackageRepository, IRegistrationCourseRepository {
  constructor(private readonly requireFinancialTerms = false) {}
  async create(input: CreateCoursePackageInput, creatorUserId: string, now: Date, context: ITransactionContext): Promise<ICoursePackage> {
    const session = requireMongoTransactionSession(context, CoursePackageModel.db);
    const entity = createCoursePackage(input, new Types.ObjectId().toHexString(), creatorUserId, now);
    const document = new CoursePackageModel(CoursePackageMapper.toPersistence(entity));
    // Preserve the caller's validated audit timestamp. Duplicate-key errors abort the transaction.
    await document.save({ session, timestamps: false });
    return CoursePackageMapper.toEntity(document.toObject());
  }

  findById(id: string, context?: ITransactionContext): Promise<ICoursePackage | null> {
    return this.find({ _id: objectId(id) }, optionalSession(context));
  }

  findByCode(canonicalCode: string, context?: ITransactionContext): Promise<ICoursePackage | null> {
    return this.find({ code: normalizeCourseCode(canonicalCode) }, optionalSession(context));
  }

  async listAdmin(filter: ICoursePackageListFilter, pagination: ICoursePackagePagination): Promise<ICoursePackagePage<ICoursePackage>> {
    optionalSession();
    if (!filter || typeof filter !== "object" || Array.isArray(filter) ||
      Object.keys(filter).some((key) => key !== "isActive" && key !== "search")) throw new ValidationError();
    const match: QueryFilter<ICoursePackageModel> = {};
    if (filter.isActive !== undefined) match.isActive = validateCourseBoolean(filter.isActive);
    if (filter.search !== undefined) {
      if (typeof filter.search !== "string") throw new ValidationError();
      const search = filter.search.trim();
      if (search.length > config.MAX_NAME_LENGTH) throw new ValidationError();
      if (search) {
        const escaped = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
        match.$or = [{ code: escaped }, { name: escaped }];
      }
    }
    return this.listPage<CoursePackagePersistence, ICoursePackage>(match, checkedPagination(pagination), CoursePackageMapper.toEntity);
  }

  update(condition: ICoursePackageMutationCondition, changes: UpdateCoursePackageInput,
    context: ITransactionContext): Promise<ICoursePackage | null> {
    return this.mutate(condition, changes, context);
  }

  activate(condition: ICoursePackageMutationCondition, context: ITransactionContext): Promise<ICoursePackage | null> {
    return this.mutate(condition, {}, context, true);
  }

  deactivate(condition: ICoursePackageMutationCondition, context: ITransactionContext): Promise<ICoursePackage | null> {
    return this.mutate(condition, {}, context, false);
  }

  async listSelectable(activeVehicleClassIds: readonly string[], pagination: ICoursePackagePagination):
    Promise<ICoursePackagePage<ISelectableCoursePackage>> {
    optionalSession();
    const page = checkedPagination(pagination);
    const match = this.selectableMatch(activeVehicleClassIds);
    if (!match) return { items: [], page: page.page, limit: page.limit, total: 0, totalPages: 0 };
    return this.listPage<SelectableCoursePackagePersistence, ISelectableCoursePackage>(match, page, CoursePackageMapper.toSelectable, selectableProjection);
  }

  async listRegistrationChoices(activeVehicleClassIds: readonly string[], pagination: ICoursePackagePagination, referenceCodes?: ReadonlyMap<string, string>): Promise<ICoursePackagePage<RegistrationCourseChoice>> {
    optionalSession();
    const page = checkedPagination(pagination);
    const match = this.selectableMatch(activeVehicleClassIds);
    if (!match) return { items: [], page: page.page, limit: page.limit, total: 0, totalPages: 0 };
    if (this.requireFinancialTerms) {
      const candidates = await CoursePackageModel.find(match).lean().exec();
      const eligible = candidates.flatMap((record) => {
        try {
          const course = CoursePackageMapper.toEntity(record);
          if (!course.financialTerms || !referenceCodes) return [];
          checkTrainingReferences(course.financialTerms, course.vehicleClassIds.map((id) => referenceCodes.get(id) ?? ""));
          return [{ _id: record._id, version: record.version }];
        } catch (error) { if (error instanceof ValidationError) return []; throw error; }
      });
      if (!eligible.length) return { items: [], page: page.page, limit: page.limit, total: 0, totalPages: 0 };
      match.$or = eligible;
    }
    if (!this.requireFinancialTerms) match.financialTerms = { $exists: false };
    const projection = { _id: 1, version: 1, vehicleClassIds: 1, includesTheory: 1 } as const;
    return this.listPage<Pick<SelectableCoursePackagePersistence, "_id" | "version" | "vehicleClassIds" | "includesTheory">, RegistrationCourseChoice>(match, page,
      (row) => {
        if (!(row._id instanceof Types.ObjectId) || !Array.isArray(row.vehicleClassIds) || row.vehicleClassIds.some((id) => !(id instanceof Types.ObjectId))) throw new ValidationError();
        return { id: row._id.toHexString(), version: validateCourseVersion(row.version), vehicleClassIds: row.vehicleClassIds.map((id) => id.toHexString()), includesTheory: validateCourseBoolean(row.includesTheory) };
      }, projection);
  }

  private selectableMatch(activeVehicleClassIds: readonly string[]): QueryFilter<ICoursePackageModel> | null {
    if (!Array.isArray(activeVehicleClassIds)) throw new ValidationError();
    const ids = Array.from(new Set(Array.from(activeVehicleClassIds, normalizeCoursePackageId)), objectId);
    if (ids.length === 0) return null;
    // The supplied authoritative set is informational. Future submission must fence the references again.
    return {
      isActive: true,
      "vehicleClassIds.0": { $exists: true },
      vehicleClassIds: { $type: "array", $not: { $elemMatch: { $nin: ids } } },
      // Explicit set checks also exclude malformed arrays, duplicate members and nested values before counting.
      $expr: { $cond: [{ $isArray: "$vehicleClassIds" }, { $and: [
        { $eq: ["$isActive", true] },
        { $gte: [{ $size: "$vehicleClassIds" }, config.MIN_VEHICLE_CLASS_COUNT] },
        { $lte: [{ $size: "$vehicleClassIds" }, config.MAX_VEHICLE_CLASS_COUNT] },
        { $eq: [{ $size: "$vehicleClassIds" }, { $size: { $setUnion: ["$vehicleClassIds", []] } }] },
        { $setIsSubset: ["$vehicleClassIds", ids] },
      ] }, false] },
    };
  }

  async fenceForSubmission(id: string, selectedVersion: number, context: ITransactionContext): Promise<ICoursePackage | null> {
    const session = requireMongoTransactionSession(context, CoursePackageModel.db);
    const match = { _id: objectId(id), version: validateCourseVersion(selectedVersion), isActive: true };
    const current = await this.find(match, session);
    if (current === null) return null;
    incrementSubmissionFence(current.submissionFence);
    return this.conditionalWrite({ ...match, submissionFence: current.submissionFence },
      { $inc: { submissionFence: 1 } }, session);
  }

  private async mutate(condition: ICoursePackageMutationCondition, changes: UpdateCoursePackageInput,
    context: ITransactionContext, targetStatus?: boolean): Promise<ICoursePackage | null> {
    const session = requireMongoTransactionSession(context, CoursePackageModel.db);
    const normalized = normalizeCourseUpdate(changes);
    if (targetStatus === undefined && Object.keys(normalized).length === 0) throw new ValidationError(ErrorMessage.INVALID_REQUEST);
    const match = { _id: objectId(condition.id), version: validateCourseVersion(condition.expectedVersion),
      ...(targetStatus === undefined ? {} : { isActive: !targetStatus }) };
    const actor = objectId(condition.updatedByUserId);
    const updatedAt = copyCourseDate(condition.updatedAt);
    const current = await this.find(match, session);
    if (current === null) return null;
    const updated = validateCoursePackage({ ...current, ...normalized });
    if (this.requireFinancialTerms && (targetStatus === true || (current.isActive && targetStatus !== false)) && !updated.financialTerms) throw new ValidationError();
    incrementCourseVersion(current.version);
    if (updatedAt < current.createdAt) throw new ValidationError();
    const fields = {
      ...(normalized.name === undefined ? {} : { name: normalized.name }),
      ...(normalized.description === undefined ? {} : { description: normalized.description }),
      ...(normalized.vehicleClassIds === undefined ? {} : { vehicleClassIds: normalized.vehicleClassIds.map(objectId) }),
      ...(normalized.includesTheory === undefined ? {} : { includesTheory: normalized.includesTheory }),
      ...(normalized.amountMinor === undefined ? {} : { amountMinor: normalized.amountMinor }),
      ...(normalized.financialTerms === undefined ? {} : { financialTerms: normalized.financialTerms }),
      ...(targetStatus === undefined ? {} : { isActive: targetStatus }),
      updatedByUserId: actor, updatedAt,
    };
    return this.conditionalWrite(match, { $set: fields, $inc: { version: 1 } }, session);
  }

  private async conditionalWrite(match: QueryFilter<ICoursePackageModel>,
    update: UpdateQuery<ICoursePackageModel>, session: ClientSession): Promise<ICoursePackage | null> {
    const record = await CoursePackageModel.findOneAndUpdate(match, update,
      { session, returnDocument: "after", runValidators: true, timestamps: false }).lean().exec();
    return record === null ? null : CoursePackageMapper.toEntity(record);
  }

  private async find(match: QueryFilter<ICoursePackageModel>, session: ClientSession | null): Promise<ICoursePackage | null> {
    // Lean reads preserve stored values for strict mapper validation instead of hydrating defaults.
    const record = await CoursePackageModel.findOne(match).session(session).lean().exec();
    return record === null ? null : CoursePackageMapper.toEntity(record);
  }

  private async listPage<TRecord, TEntity>(
    match: QueryFilter<ICoursePackageModel>, pagination: ICoursePackagePagination,
    map: (record: TRecord) => TEntity, projection?: Readonly<Record<string, 1>>,
  ): Promise<ICoursePackagePage<TEntity>> {
    const pipeline: PipelineStage[] = [{ $match: match }, { $sort: { name: 1, _id: 1 } }];
    if (projection) pipeline.push({ $project: projection });
    // Both results and count consume the same filtered input stream before pagination.
    pipeline.push({ $facet: { items: [{ $skip: pagination.offset }, { $limit: pagination.limit }], count: [{ $count: "total" }] } });
    const [result] = await CoursePackageModel.aggregate<PageFacet<TRecord>>(pipeline).exec();
    const total = result?.count[0]?.total ?? 0;
    return {
      items: (result?.items ?? []).map(map), page: pagination.page, limit: pagination.limit,
      total, totalPages: Math.ceil(total / pagination.limit),
    };
  }
}
