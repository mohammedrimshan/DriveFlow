import type { ICoursePackage, ISelectableCoursePackage } from "../../domain/entities/course-package.entity.js";

export type SelectableCoursePackageDTO = ISelectableCoursePackage;
export type AdminCoursePackageDTO = Omit<ICoursePackage, "submissionFence" | "createdAt" | "updatedAt"> & {
  readonly createdAt: string;
  readonly updatedAt: string;
};
