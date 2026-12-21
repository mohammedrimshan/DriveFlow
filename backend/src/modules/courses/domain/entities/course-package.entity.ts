import type { COURSE_PACKAGE_CONFIG } from "../../../../config/course-package.config.js";
import type { CourseFinancialTerms } from "../services/course-financial-terms.js";
import type { MasterDataType } from "../../../../shared/constants/enums/index.js";

export interface ICoursePackage {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly description: string | null;
  readonly vehicleClassIds: readonly string[];
  readonly includesTheory: boolean;
  readonly amountMinor: number;
  readonly financialTerms?: CourseFinancialTerms;
  readonly currency: typeof COURSE_PACKAGE_CONFIG.CURRENCY;
  readonly version: number;
  readonly submissionFence: number;
  readonly isActive: boolean;
  readonly createdByUserId: string;
  readonly updatedByUserId: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export type CoursePackageEditableFields = Pick<ICoursePackage,
  "name" | "description" | "vehicleClassIds" | "includesTheory" | "amountMinor" | "financialTerms">;

export type CreateCoursePackageInput = Omit<CoursePackageEditableFields, "description"> & {
  readonly code: string;
  readonly description?: string | null;
};

export type UpdateCoursePackageInput = Partial<CoursePackageEditableFields>;

// Authoritative Master Data information supplied by future application services.
export interface ICourseVehicleClassReference {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly type: MasterDataType;
  readonly isActive: boolean;
}

export type ISelectableCoursePackage = Pick<ICoursePackage,
  "id" | "code" | "name" | "description" | "vehicleClassIds" | "includesTheory" | "version">;
