import type { CreateCoursePackageInput, UpdateCoursePackageInput } from "../../domain/entities/course-package.entity.js";
import type { ICoursePackageListFilter } from "../../domain/repositories/course-package.repository.interface.js";

export type CreateCoursePackageDTO = CreateCoursePackageInput;
export type UpdateCoursePackageDTO = UpdateCoursePackageInput & { readonly expectedVersion: number };
export interface CoursePackageVersionDTO { readonly expectedVersion: number }
export interface CoursePackageListDTO extends ICoursePackageListFilter {
  readonly page?: number;
  readonly limit?: number;
}
