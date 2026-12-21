import type { COURSE_PACKAGE_CONFIG } from "../../../../config/course-package.config.js";
import { immutableFinancialTerms, type CourseFinancialTerms } from "../services/course-financial-terms.js";
import { ValidationError } from "../../../../shared/errors/index.js";
import {
  copyCourseDate,
  isCoursePackageEligible,
  validateCoursePackage,
} from "../services/course-package-policy.js";
import type { ICoursePackage, ICourseVehicleClassReference } from "./course-package.entity.js";

export interface ICoursePackageSnapshot {
  readonly courseId: string;
  readonly code: string;
  readonly name: string;
  readonly vehicleClasses: readonly {
    readonly id: string;
    readonly code: string;
    readonly name: string;
  }[];
  readonly includesTheory: boolean;
  readonly amountMinor: number;
  readonly financialTerms?: CourseFinancialTerms;
  readonly currency: typeof COURSE_PACKAGE_CONFIG.CURRENCY;
  readonly version: number;
  readonly capturedAt: Date;
}

/** Pure construction only. The future caller must first fence the selected course version
 * and authoritative vehicle classes in its registration transaction. Persistent immutability
 * will be enforced by the Student persistence contract.
 */
export function createCoursePackageSnapshot(
  course: ICoursePackage,
  references: readonly ICourseVehicleClassReference[],
  capturedAt: Date,
): ICoursePackageSnapshot {
  const validated = validateCoursePackage(course);
  if (!isCoursePackageEligible(validated, references)) throw new ValidationError();

  const vehicleClasses = validated.vehicleClassIds.map((id) => {
    const reference = references.find((entry) => typeof entry.id === "string" && entry.id.toLowerCase() === id);
    if (!reference) throw new ValidationError();
    return Object.freeze({ id, code: reference.code, name: reference.name });
  });

  return Object.freeze({
    courseId: validated.id,
    code: validated.code,
    name: validated.name,
    vehicleClasses: Object.freeze(vehicleClasses),
    includesTheory: validated.includesTheory,
    amountMinor: validated.amountMinor,
    ...(validated.financialTerms === undefined ? {} : { financialTerms: immutableFinancialTerms(validated.financialTerms, validated.amountMinor) }),
    currency: validated.currency,
    version: validated.version,
    capturedAt: copyCourseDate(capturedAt),
  });
}
