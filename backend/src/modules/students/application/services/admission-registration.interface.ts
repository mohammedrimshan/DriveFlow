import type { ICoursePackageSnapshot } from "../../../courses/domain/entities/course-package-snapshot.entity.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
export interface IAdmissionRegistration {
  initialize(studentId: string, userId: string, snapshot: ICoursePackageSnapshot, context: ITransactionContext): Promise<void>;
}
