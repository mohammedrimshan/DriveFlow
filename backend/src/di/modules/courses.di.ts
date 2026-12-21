import { instanceCachingFactory, type DependencyContainer } from "tsyringe";
import { DI_TOKENS } from "../tokens.js";
import type { ITransactionManager } from "../../shared/interfaces/transaction-manager.interface.js";
import type { IVehicleClassReferenceRepository } from "../../modules/master-data/domain/repositories/vehicle-class-reference.repository.interface.js";
import type { ICoursePackageRepository } from "../../modules/courses/domain/repositories/course-package.repository.interface.js";
import { CoursePackageRepository } from "../../modules/courses/infrastructure/repositories/course-package.repository.js";
import { CoursePackageSnapshotService } from "../../modules/courses/application/services/course-package-snapshot.service.js";
import { ActivateCoursePackageUseCase, CreateCoursePackageUseCase, DeactivateCoursePackageUseCase, GetCoursePackageUseCase,
  ListCoursePackagesUseCase, ListSelectableCoursePackagesUseCase, UpdateCoursePackageUseCase } from "../../modules/courses/application/use-cases/course-package.use-cases.js";
import { CoursePackageController } from "../../modules/courses/presentation/controllers/course-package.controller.js";

export function registerCourseDependencies(container: DependencyContainer, requireFinancialTerms = false): void {
  const tokens = DI_TOKENS.COURSES;
  const repository = (c: DependencyContainer) => c.resolve<ICoursePackageRepository>(tokens.REPOSITORY);
  const references = (c: DependencyContainer) => c.resolve<IVehicleClassReferenceRepository>(DI_TOKENS.MASTER_DATA.VEHICLE_CLASS_REFERENCE_REPOSITORY);
  const transactions = (c: DependencyContainer) => c.resolve<ITransactionManager>(DI_TOKENS.TRANSACTION_MANAGER);
  container.register<ICoursePackageRepository>(tokens.REPOSITORY, { useFactory: instanceCachingFactory(() => new CoursePackageRepository(requireFinancialTerms)) });
  container.register(tokens.SNAPSHOT, { useFactory: (c) => new CoursePackageSnapshotService(repository(c), references(c)) });
  container.register(tokens.CREATE, { useFactory: (c) => new CreateCoursePackageUseCase(repository(c), references(c), transactions(c)) });
  container.register(tokens.UPDATE, { useFactory: (c) => new UpdateCoursePackageUseCase(repository(c), references(c), transactions(c)) });
  container.register(tokens.LIST, { useFactory: (c) => new ListCoursePackagesUseCase(repository(c)) });
  container.register(tokens.GET, { useFactory: (c) => new GetCoursePackageUseCase(repository(c)) });
  container.register(tokens.ACTIVATE, { useFactory: (c) => new ActivateCoursePackageUseCase(repository(c), references(c), transactions(c)) });
  container.register(tokens.DEACTIVATE, { useFactory: (c) => new DeactivateCoursePackageUseCase(repository(c), transactions(c)) });
  container.register(tokens.SELECTABLE, { useFactory: (c) => new ListSelectableCoursePackagesUseCase(repository(c), references(c)) });
  container.register(tokens.CONTROLLER, { useFactory: (c) => new CoursePackageController(
    c.resolve(tokens.CREATE), c.resolve(tokens.LIST), c.resolve(tokens.GET), c.resolve(tokens.UPDATE), c.resolve(tokens.ACTIVATE), c.resolve(tokens.DEACTIVATE)) });
}
