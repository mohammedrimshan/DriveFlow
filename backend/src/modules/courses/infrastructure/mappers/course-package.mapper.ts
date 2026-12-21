import { Types } from "mongoose";

import { ValidationError } from "../../../../shared/errors/index.js";
import type { ICoursePackage, ISelectableCoursePackage } from "../../domain/entities/course-package.entity.js";
import {
  normalizeCourseCode, normalizeCourseDescription, normalizeCourseName, normalizeCourseVehicleClassIds,
  validateCourseBoolean, validateCoursePackage, validateCourseVersion,
} from "../../domain/services/course-package-policy.js";
import type { ICoursePackageModel } from "../models/course-package.model.js";

export type CoursePackagePersistence = ICoursePackageModel & { _id: Types.ObjectId };
export type SelectableCoursePackagePersistence = Pick<CoursePackagePersistence,
  "_id" | "code" | "name" | "description" | "vehicleClassIds" | "includesTheory" | "version">;

function toId(value: unknown): string {
  if (!(value instanceof Types.ObjectId)) throw new ValidationError();
  return value.toHexString();
}

export class CoursePackageMapper {
  static toPersistence(entity: ICoursePackage): CoursePackagePersistence {
    const validated = validateCoursePackage(entity);
    return {
      _id: new Types.ObjectId(validated.id),
      code: validated.code, name: validated.name, description: validated.description,
      vehicleClassIds: validated.vehicleClassIds.map((id) => new Types.ObjectId(id)),
      includesTheory: validated.includesTheory, amountMinor: validated.amountMinor, currency: validated.currency,
      ...(validated.financialTerms === undefined ? {} : { financialTerms: validated.financialTerms }),
      version: validated.version, submissionFence: validated.submissionFence, isActive: validated.isActive,
      createdByUserId: new Types.ObjectId(validated.createdByUserId), updatedByUserId: new Types.ObjectId(validated.updatedByUserId),
      createdAt: validated.createdAt, updatedAt: validated.updatedAt,
    };
  }

  static toEntity(record: CoursePackagePersistence): ICoursePackage {
    return validateCoursePackage({
      ...CoursePackageMapper.toSelectable(record),
      ...(record.financialTerms === undefined ? {} : { financialTerms: record.financialTerms }),
      amountMinor: record.amountMinor, currency: record.currency, submissionFence: record.submissionFence,
      isActive: record.isActive, createdByUserId: toId(record.createdByUserId), updatedByUserId: toId(record.updatedByUserId),
      createdAt: record.createdAt, updatedAt: record.updatedAt,
    });
  }

  static toSelectable(record: SelectableCoursePackagePersistence): ISelectableCoursePackage {
    const code = normalizeCourseCode(record.code);
    const name = normalizeCourseName(record.name);
    const description = normalizeCourseDescription(record.description);
    // Stored values must already be canonical. Do not silently repair an incompatible record.
    if (code !== record.code || name !== record.name || description !== record.description || !Array.isArray(record.vehicleClassIds)) {
      throw new ValidationError();
    }
    return Object.freeze({
      id: toId(record._id), code, name, description,
      vehicleClassIds: normalizeCourseVehicleClassIds(Array.from(record.vehicleClassIds, toId)),
      includesTheory: validateCourseBoolean(record.includesTheory), version: validateCourseVersion(record.version),
    });
  }
}
