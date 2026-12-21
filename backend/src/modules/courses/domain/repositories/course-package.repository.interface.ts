import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type {
  CreateCoursePackageInput,
  ICoursePackage,
  ISelectableCoursePackage,
  UpdateCoursePackageInput,
} from "../entities/course-package.entity.js";
import type { ICoursePackagePagination } from "../services/course-package-policy.js";

export interface ICoursePackageListFilter {
  readonly isActive?: boolean;
  readonly search?: string;
}

export interface ICoursePackagePage<T> {
  readonly items: readonly T[];
  readonly page: number;
  readonly limit: number;
  readonly total: number;
  readonly totalPages: number;
}

export type RegistrationCourseChoice = Pick<ICoursePackage, "id" | "version" | "vehicleClassIds" | "includesTheory">;
export interface IRegistrationCourseRepository extends Pick<ICoursePackageRepository, "findById"> {
  listRegistrationChoices(activeVehicleClassIds: readonly string[], pagination: ICoursePackagePagination, referenceCodes?: ReadonlyMap<string, string>): Promise<ICoursePackagePage<RegistrationCourseChoice>>;
}

export interface ICoursePackageMutationCondition {
  readonly id: string;
  readonly expectedVersion: number;
  readonly updatedByUserId: string;
  readonly updatedAt: Date;
}

export interface ICoursePackageRepository {
  // The caller validates and fences eligible Master Data references in the same transaction.
  create(input: CreateCoursePackageInput, creatorUserId: string, now: Date, context: ITransactionContext): Promise<ICoursePackage>;
  findById(id: string, context?: ITransactionContext): Promise<ICoursePackage | null>;
  findByCode(canonicalCode: string, context?: ITransactionContext): Promise<ICoursePackage | null>;
  listAdmin(filter: ICoursePackageListFilter, pagination: ICoursePackagePagination): Promise<ICoursePackagePage<ICoursePackage>>;

  // Conditional administrative mutations increment the business version and record the actor
  // and timestamp. Null means the required conditional write did not match. The caller must
  // fence references as needed. No-op and repeated status semantics await application approval.
  update(condition: ICoursePackageMutationCondition, changes: UpdateCoursePackageInput,
    context: ITransactionContext): Promise<ICoursePackage | null>;
  activate(condition: ICoursePackageMutationCondition, context: ITransactionContext): Promise<ICoursePackage | null>;
  deactivate(condition: ICoursePackageMutationCondition, context: ITransactionContext): Promise<ICoursePackage | null>;

  // IDs come from authoritative active VEHICLE_CLASS records. Match explicitly active packages
  // whose every reference belongs to that set before counting and paginating. Project safe fields only.
  listSelectable(activeVehicleClassIds: readonly string[], pagination: ICoursePackagePagination):
    Promise<ICoursePackagePage<ISelectableCoursePackage>>;

  // Match the originally selected version and active status, then increment only submissionFence.
  // Preserve administrative timestamps, audit actor and business version. Return the authoritative
  // package or null on conflict. The caller must fence its references and create the student in
  // the same transaction. A retried operation must retain the originally selected version.
  fenceForSubmission(id: string, selectedVersion: number, context: ITransactionContext): Promise<ICoursePackage | null>;
}
