import { ErrorCode, ErrorMessage, HttpStatusCode } from "../../../../shared/constants/enums/index.js";
import { AppError, ConflictError, ValidationError } from "../../../../shared/errors/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { ITransactionManager } from "../../../../shared/interfaces/transaction-manager.interface.js";
import type { IVehicleClassReferenceRepository } from "../../../master-data/domain/repositories/vehicle-class-reference.repository.interface.js";
import type { ICoursePackage } from "../../domain/entities/course-package.entity.js";
import type { ICoursePackageRepository } from "../../domain/repositories/course-package.repository.interface.js";
import { normalizeCourseCreation, normalizeCoursePackageId, normalizeCourseUpdate, validateCourseBoolean, validateCoursePagination, validateCourseVersion } from "../../domain/services/course-package-policy.js";
import { COURSE_PACKAGE_CONFIG } from "../../../../config/course-package.config.js";
import type { CoursePackageListDTO, CoursePackageVersionDTO, CreateCoursePackageDTO, UpdateCoursePackageDTO } from "../dto/course-package-request.dto.js";
import { CoursePackageResponseMapper as Mapper } from "../mappers/course-package-response.mapper.js";

import { checkTrainingReferences } from "../../domain/services/course-financial-terms.js";

export function courseNotFound(): AppError {
  return new AppError(ErrorMessage.COURSE_PACKAGE_NOT_FOUND, HttpStatusCode.NOT_FOUND, ErrorCode.COURSE_PACKAGE_NOT_FOUND);
}

export function courseConflict(): AppError {
  return new AppError(ErrorMessage.COURSE_PACKAGE_VERSION_CONFLICT, HttpStatusCode.CONFLICT, ErrorCode.COURSE_PACKAGE_VERSION_CONFLICT);
}

export function courseUnavailable(): AppError {
  return new AppError(ErrorMessage.COURSE_PACKAGE_UNAVAILABLE, HttpStatusCode.CONFLICT, ErrorCode.COURSE_PACKAGE_UNAVAILABLE);
}

export async function fenceReferences(references: IVehicleClassReferenceRepository, ids: readonly string[], context: ITransactionContext) {
  try {
    return await references.fenceActiveVehicleClasses(ids, context);
  } catch (error) {
    if (error instanceof ValidationError) throw courseUnavailable();
    throw error;
  }
}

async function currentCourse(repository: ICoursePackageRepository, id: string, version: number, context: ITransactionContext): Promise<ICoursePackage> {
  const course = await repository.findById(id, context);
  if (!course) throw courseNotFound();
  if (course.version !== version) throw courseConflict();
  return course;
}

function changedCourse(course: ICoursePackage | null): ICoursePackage {
  if (!course) throw courseConflict();
  return course;
}

function condition(id: string, expectedVersion: number, actor: string) {
  return { id: normalizeCoursePackageId(id), expectedVersion: validateCourseVersion(expectedVersion),
    updatedByUserId: normalizeCoursePackageId(actor), updatedAt: new Date() };
}

function statusCondition(id: string, body: CoursePackageVersionDTO, actor: string) {
  if (!body || typeof body !== "object" || Object.keys(body).some((key) => key !== "expectedVersion")) throw new ValidationError();
  return condition(id, body.expectedVersion, actor);
}

export class CreateCoursePackageUseCase {
  constructor(private readonly repository: ICoursePackageRepository, private readonly references: IVehicleClassReferenceRepository,
    private readonly transactions: ITransactionManager) {}

  async execute(input: CreateCoursePackageDTO, actor: string) {
    const data = normalizeCourseCreation(input);
    const creator = normalizeCoursePackageId(actor);
    const now = new Date();
    try {
      const result = await this.transactions.execute(async (context) => {
        const references = await fenceReferences(this.references, data.vehicleClassIds, context);
        if (data.financialTerms) checkTrainingReferences(data.financialTerms, references.map((reference) => reference.code));
        return this.repository.create(data, creator, now, context);
      });
      return Mapper.toAdmin(result);
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
        throw new ConflictError(ErrorMessage.RESOURCE_ALREADY_EXISTS);
      }
      throw error;
    }
  }
}

export class UpdateCoursePackageUseCase {
  constructor(private readonly repository: ICoursePackageRepository, private readonly references: IVehicleClassReferenceRepository,
    private readonly transactions: ITransactionManager) {}

  async execute(id: string, body: UpdateCoursePackageDTO, actor: string) {
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new ValidationError();
    const { expectedVersion, ...changes } = body;
    const normalized = normalizeCourseUpdate(changes);
    if (Object.keys(normalized).length === 0) throw new ValidationError();
    const expected = condition(id, expectedVersion, actor);
    return Mapper.toAdmin(await this.transactions.execute(async (context) => {
      const current = await currentCourse(this.repository, expected.id, expected.expectedVersion, context);
      if (normalized.vehicleClassIds !== undefined || normalized.financialTerms !== undefined) {
        const references = await fenceReferences(this.references, normalized.vehicleClassIds ?? current.vehicleClassIds, context);
        const terms = normalized.financialTerms ?? current.financialTerms;
        if (terms) checkTrainingReferences(terms, references.map((reference) => reference.code));
      }
      return changedCourse(await this.repository.update(expected, normalized, context));
    }));
  }
}

export class ActivateCoursePackageUseCase {
  constructor(private readonly repository: ICoursePackageRepository, private readonly references: IVehicleClassReferenceRepository,
    private readonly transactions: ITransactionManager) {}

  async execute(id: string, body: CoursePackageVersionDTO, actor: string) {
    const expected = statusCondition(id, body, actor);
    return Mapper.toAdmin(await this.transactions.execute(async (context) => {
      const course = await currentCourse(this.repository, expected.id, expected.expectedVersion, context);
      if (course.isActive) throw courseConflict();
      const references = await fenceReferences(this.references, course.vehicleClassIds, context);
      if (course.financialTerms) checkTrainingReferences(course.financialTerms, references.map((reference) => reference.code));
      return changedCourse(await this.repository.activate(expected, context));
    }));
  }
}

export class DeactivateCoursePackageUseCase {
  constructor(private readonly repository: ICoursePackageRepository, private readonly transactions: ITransactionManager) {}

  async execute(id: string, body: CoursePackageVersionDTO, actor: string) {
    const expected = statusCondition(id, body, actor);
    return Mapper.toAdmin(await this.transactions.execute(async (context) => {
      const course = await currentCourse(this.repository, expected.id, expected.expectedVersion, context);
      if (!course.isActive) throw courseConflict();
      return changedCourse(await this.repository.deactivate(expected, context));
    }));
  }
}

export class GetCoursePackageUseCase {
  constructor(private readonly repository: ICoursePackageRepository) {}
  async execute(id: string) {
    const course = await this.repository.findById(normalizeCoursePackageId(id));
    if (!course) throw courseNotFound();
    return Mapper.toAdmin(course);
  }
}

export class ListCoursePackagesUseCase {
  constructor(private readonly repository: ICoursePackageRepository) {}
  async execute(query: CoursePackageListDTO = {}) {
    if (!query || typeof query !== "object" || Array.isArray(query) ||
      Object.keys(query).some((key) => !["page", "limit", "isActive", "search"].includes(key))) throw new ValidationError();
    const { page, limit, isActive, search } = query;
    if (isActive !== undefined) validateCourseBoolean(isActive);
    if (search !== undefined && (typeof search !== "string" || search.trim().length > COURSE_PACKAGE_CONFIG.MAX_NAME_LENGTH)) throw new ValidationError();
    const result = await this.repository.listAdmin({ isActive, search }, validateCoursePagination(page, limit));
    return Mapper.toPage(result, Mapper.toAdmin);
  }
}

export class ListSelectableCoursePackagesUseCase {
  constructor(private readonly repository: ICoursePackageRepository, private readonly references: IVehicleClassReferenceRepository) {}
  async execute(page?: number, limit?: number) {
    const pagination = validateCoursePagination(page, limit);
    const references = await this.references.listActiveVehicleClasses();
    const result = await this.repository.listSelectable(references.map(({ id }) => id), pagination);
    return Mapper.toPage(result, Mapper.toSelectable);
  }
}
