import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { IStudentProfile } from "../entities/student-profile.entity.js";
import type { ICoursePackageSnapshot } from "../../../courses/domain/entities/course-package-snapshot.entity.js";
import type { StudentPaymentStatus } from "../../../../shared/constants/enums/index.js";
export interface IAdmissionProfileRepository {
  findByUserId(id: string, context?: ITransactionContext): Promise<IStudentProfile | null>;
  historicalTerms(id: string, context: ITransactionContext): Promise<{ snapshot: ICoursePackageSnapshot; paymentStatus: StudentPaymentStatus | null } | null>;
  recordAdmissionEvent(id: string, action: "REVIEW_STARTED" | "REVIEW_PASSED" | "APPROVED" | "REJECTED" | "REOPENED", actor: string, reason: string | null, now: Date, context: ITransactionContext): Promise<void>;
  updatePaymentProjection(id: string, status: StudentPaymentStatus, actor: string | null, now: Date, context: ITransactionContext): Promise<void>;
}
