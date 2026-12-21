import { COURSE_PACKAGE_CONFIG as config } from "../../../../config/course-package.config.js";
import { ErrorMessage, MasterDataType } from "../../../../shared/constants/enums/index.js";
import { ValidationError } from "../../../../shared/errors/index.js";
import type {
  CoursePackageEditableFields,
  CreateCoursePackageInput,
  ICoursePackage,
  ICourseVehicleClassReference,
  UpdateCoursePackageInput,
} from "../entities/course-package.entity.js";

import { parseFinancialTerms, validateFinancialTerms } from "./course-financial-terms.js";

const editableFields = ["name", "description", "vehicleClassIds", "includesTheory", "amountMinor", "financialTerms"] as const;

function validateInputFields(input: unknown, allowed: readonly string[]): void {
  if (typeof input !== "object" || input === null || Array.isArray(input) ||
    Object.keys(input).some((field) => !allowed.includes(field))) {
    throw new ValidationError(ErrorMessage.INVALID_REQUEST);
  }
}

export function normalizeCoursePackageId(value: unknown): string {
  if (typeof value !== "string" || value.length !== 24 || /[^a-fA-F0-9]/.test(value)) {
    throw new ValidationError(ErrorMessage.INVALID_ID);
  }
  return value.toLowerCase();
}

export function normalizeCourseCode(value: unknown): string {
  if (typeof value !== "string") throw new ValidationError();
  const trimmed = value.trim();
  const normalized = trimmed.toUpperCase();
  // Reject non-ASCII input before case conversion can turn it into an allowed code.
  if (/[^\x00-\x7f]/.test(trimmed) || normalized.length < config.MIN_CODE_LENGTH ||
    normalized.length > config.MAX_CODE_LENGTH || !config.CODE_PATTERN.test(normalized)) {
    throw new ValidationError();
  }
  return normalized;
}

export function normalizeCourseName(value: unknown): string {
  if (typeof value !== "string") throw new ValidationError();
  const name = value.trim();
  if (name.length < config.MIN_NAME_LENGTH || name.length > config.MAX_NAME_LENGTH) throw new ValidationError();
  return name;
}

export function normalizeCourseDescription(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new ValidationError();
  const description = value.trim();
  if (description.length > config.MAX_DESCRIPTION_LENGTH) throw new ValidationError();
  return description || null;
}

export function validateCourseAmountMinor(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) ||
    value < config.MIN_AMOUNT_MINOR || value > config.MAX_AMOUNT_MINOR) {
    throw new ValidationError();
  }
  return value;
}

export function normalizeCourseVehicleClassIds(value: unknown): readonly string[] {
  if (!Array.isArray(value) || value.length < config.MIN_VEHICLE_CLASS_COUNT ||
    value.length > config.MAX_VEHICLE_CLASS_COUNT) throw new ValidationError();
  const ids = Array.from(value, (id: unknown) => normalizeCoursePackageId(id));
  if (new Set(ids).size !== ids.length) throw new ValidationError();
  return Object.freeze(ids);
}

export function validateCourseBoolean(value: unknown): boolean {
  if (typeof value !== "boolean") throw new ValidationError();
  return value;
}

export function validateCourseVersion(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < config.INITIAL_VERSION) {
    throw new ValidationError();
  }
  return value;
}

export function validateSubmissionFence(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < config.INITIAL_SUBMISSION_FENCE) {
    throw new ValidationError();
  }
  return value;
}

export function incrementCourseVersion(value: number): number {
  return validateCourseVersion(validateCourseVersion(value) + 1);
}

export function incrementSubmissionFence(value: number): number {
  return validateSubmissionFence(validateSubmissionFence(value) + 1);
}

export function matchesCourseVersion(currentVersion: number, expectedVersion: number): boolean {
  return validateCourseVersion(currentVersion) === validateCourseVersion(expectedVersion);
}

export function copyCourseDate(value: unknown): Date {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) throw new ValidationError();
  return new Date(value.getTime());
}

export function normalizeCourseCreation(input: CreateCoursePackageInput): CoursePackageEditableFields & { readonly code: string } {
  validateInputFields(input, ["code", ...editableFields]);
  return {
    code: normalizeCourseCode(input.code),
    name: normalizeCourseName(input.name),
    description: normalizeCourseDescription(input.description),
    vehicleClassIds: normalizeCourseVehicleClassIds(input.vehicleClassIds),
    includesTheory: validateCourseBoolean(input.includesTheory),
    amountMinor: validateCourseAmountMinor(input.amountMinor),
    ...(input.financialTerms === undefined ? {} : { financialTerms: validateFinancialTerms(input.financialTerms, input.amountMinor) }),
  };
}

export function normalizeCourseUpdate(input: UpdateCoursePackageInput): UpdateCoursePackageInput {
  validateInputFields(input, editableFields);
  // Omitted fields remain unchanged. No-op and repeated lifecycle semantics belong to the application stage.
  return {
    ...(input.name === undefined ? {} : { name: normalizeCourseName(input.name) }),
    ...(input.description === undefined ? {} : { description: normalizeCourseDescription(input.description) }),
    ...(input.vehicleClassIds === undefined ? {} : { vehicleClassIds: normalizeCourseVehicleClassIds(input.vehicleClassIds) }),
    ...(input.includesTheory === undefined ? {} : { includesTheory: validateCourseBoolean(input.includesTheory) }),
    ...(input.amountMinor === undefined ? {} : { amountMinor: validateCourseAmountMinor(input.amountMinor) }),
    ...(input.financialTerms === undefined ? {} : { financialTerms: parseFinancialTerms(input.financialTerms) }),
  };
}

export function createCoursePackage(input: CreateCoursePackageInput, id: string, creatorUserId: string, now: Date): ICoursePackage {
  const actor = normalizeCoursePackageId(creatorUserId);
  return Object.freeze({
    ...normalizeCourseCreation(input),
    id: normalizeCoursePackageId(id),
    currency: config.CURRENCY,
    version: config.INITIAL_VERSION,
    submissionFence: config.INITIAL_SUBMISSION_FENCE,
    isActive: config.INITIAL_IS_ACTIVE,
    createdByUserId: actor,
    updatedByUserId: actor,
    createdAt: copyCourseDate(now),
    updatedAt: copyCourseDate(now),
  });
}

export function validateCoursePackage(entity: ICoursePackage): ICoursePackage {
  const createdAt = copyCourseDate(entity.createdAt);
  const updatedAt = copyCourseDate(entity.updatedAt);
  if (entity.currency !== config.CURRENCY || updatedAt < createdAt) throw new ValidationError();
  return Object.freeze({
    id: normalizeCoursePackageId(entity.id),
    code: normalizeCourseCode(entity.code),
    name: normalizeCourseName(entity.name),
    description: normalizeCourseDescription(entity.description),
    vehicleClassIds: normalizeCourseVehicleClassIds(entity.vehicleClassIds),
    includesTheory: validateCourseBoolean(entity.includesTheory),
    amountMinor: validateCourseAmountMinor(entity.amountMinor),
    ...(entity.financialTerms === undefined ? {} : { financialTerms: validateFinancialTerms(entity.financialTerms, entity.amountMinor) }),
    currency: config.CURRENCY,
    version: validateCourseVersion(entity.version),
    submissionFence: validateSubmissionFence(entity.submissionFence),
    isActive: validateCourseBoolean(entity.isActive),
    createdByUserId: normalizeCoursePackageId(entity.createdByUserId),
    updatedByUserId: normalizeCoursePackageId(entity.updatedByUserId),
    createdAt,
    updatedAt,
  });
}

// References must come from authoritative Master Data. This pure policy performs no persistence checks or fencing.
export function isCoursePackageEligible(
  course: Pick<ICoursePackage, "isActive" | "vehicleClassIds">,
  references: readonly ICourseVehicleClassReference[],
): boolean {
  if (course.isActive !== true) return false;
  const ids = normalizeCourseVehicleClassIds(course.vehicleClassIds);
  return ids.every((id) => {
    const matching = references.filter((reference) => typeof reference.id === "string" && reference.id.toLowerCase() === id);
    return matching.length === 1 && matching[0].type === MasterDataType.VEHICLE_CLASS && matching[0].isActive === true;
  });
}

export interface ICoursePackagePagination {
  readonly page: number;
  readonly limit: number;
  readonly offset: number;
}

export function validateCoursePagination(page: unknown = config.DEFAULT_PAGE, limit: unknown = config.DEFAULT_LIMIT): ICoursePackagePagination {
  if (typeof page !== "number" || !Number.isSafeInteger(page) || page < config.DEFAULT_PAGE ||
    typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 1 || limit > config.MAX_LIMIT) {
    throw new ValidationError();
  }
  const offset = (page - 1) * limit;
  if (!Number.isSafeInteger(offset) || offset > config.MAX_OFFSET) throw new ValidationError();
  return { page, limit, offset };
}
