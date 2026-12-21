import type { ICoursePackage, ISelectableCoursePackage } from "../../domain/entities/course-package.entity.js";
import type { ICoursePackagePage } from "../../domain/repositories/course-package.repository.interface.js";
import type { AdminCoursePackageDTO, SelectableCoursePackageDTO } from "../dto/course-package-response.dto.js";
import { normalizeCourseCode, normalizeCourseDescription, normalizeCourseName, normalizeCoursePackageId,
  normalizeCourseVehicleClassIds, validateCourseBoolean, validateCourseVersion } from "../../domain/services/course-package-policy.js";

export class CoursePackageResponseMapper {
  static toAdmin(course: ICoursePackage): AdminCoursePackageDTO {
    return {
      id: course.id, code: course.code, name: course.name, description: course.description,
      vehicleClassIds: [...course.vehicleClassIds], includesTheory: course.includesTheory,
      ...(course.financialTerms === undefined ? {} : { financialTerms: course.financialTerms }),
      amountMinor: course.amountMinor, currency: course.currency, version: course.version,
      isActive: course.isActive, createdByUserId: course.createdByUserId, updatedByUserId: course.updatedByUserId,
      createdAt: course.createdAt.toISOString(), updatedAt: course.updatedAt.toISOString(),
    };
  }

  static toSelectable(course: ISelectableCoursePackage): SelectableCoursePackageDTO {
    return {
      id: normalizeCoursePackageId(course.id), code: normalizeCourseCode(course.code), name: normalizeCourseName(course.name),
      description: normalizeCourseDescription(course.description), vehicleClassIds: [...normalizeCourseVehicleClassIds(course.vehicleClassIds)],
      includesTheory: validateCourseBoolean(course.includesTheory), version: validateCourseVersion(course.version),
    };
  }

  static toPage<T, R>(page: ICoursePackagePage<T>, map: (item: T) => R): ICoursePackagePage<R> {
    return { items: page.items.map(map), page: page.page, limit: page.limit, total: page.total, totalPages: page.totalPages };
  }
}
