import { z } from "zod";
import { ErrorMessage } from "../../../../shared/constants/enums/index.js";
import { COURSE_PACKAGE_CONFIG as config } from "../../../../config/course-package.config.js";
import { normalizeCourseCode, normalizeCourseDescription, normalizeCourseName, normalizeCoursePackageId,
  normalizeCourseVehicleClassIds, validateCourseAmountMinor, validateCourseBoolean, validateCoursePagination,
  validateCourseVersion } from "../../domain/services/course-package-policy.js";

import { parseFinancialTerms } from "../../domain/services/course-financial-terms.js";

function validated<T>(policy: (value: unknown) => T) {
  return z.unknown().transform((value, context) => {
    try { return policy(value); }
    catch {
      context.addIssue({ code: "custom", message: ErrorMessage.VALIDATION_FAILED });
      return z.NEVER;
    }
  });
}

const editable = {
  name: validated(normalizeCourseName),
  description: validated(normalizeCourseDescription).optional(),
  vehicleClassIds: validated(normalizeCourseVehicleClassIds),
  includesTheory: validated(validateCourseBoolean),
  amountMinor: validated(validateCourseAmountMinor),
  financialTerms: validated(parseFinancialTerms).optional(),
};
const strictError = { error: ErrorMessage.VALIDATION_FAILED };
export const createCoursePackageSchema = z.strictObject({ code: validated(normalizeCourseCode), ...editable }, strictError);
export const updateCoursePackageSchema = z.strictObject({
  expectedVersion: validated(validateCourseVersion),
  name: editable.name.optional(), description: editable.description, vehicleClassIds: editable.vehicleClassIds.optional(),
  includesTheory: editable.includesTheory.optional(), amountMinor: editable.amountMinor.optional(), financialTerms: editable.financialTerms,
}, strictError).refine(({ expectedVersion: _version, ...changes }) => Object.values(changes).some((value) => value !== undefined),
  ErrorMessage.VALIDATION_FAILED);
export const coursePackageVersionSchema = z.strictObject({ expectedVersion: validated(validateCourseVersion) }, strictError);
export const coursePackageIdSchema = z.strictObject({ id: validated(normalizeCoursePackageId) }, strictError);
export const emptyCourseQuerySchema = z.strictObject({}, strictError);

const positiveInteger = z.string(strictError).regex(/^[1-9][0-9]*$/, strictError).refine((value) => !/[^0-9]/.test(value), ErrorMessage.VALIDATION_FAILED)
  .transform(Number).refine(Number.isSafeInteger, ErrorMessage.VALIDATION_FAILED);
export const coursePackageListSchema = z.strictObject({
  page: positiveInteger.optional(),
  limit: positiveInteger.optional(),
  isActive: z.enum(["true", "false"], strictError).transform((value) => value === "true").optional(),
  search: z.string(strictError).trim().max(config.MAX_NAME_LENGTH, strictError).optional(),
}, strictError).refine(({ page, limit }) => {
  try { validateCoursePagination(page, limit); return true; }
  catch { return false; }
}, ErrorMessage.VALIDATION_FAILED);
