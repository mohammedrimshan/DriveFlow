import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { AccountStatus, UserRole, VerificationStatus } from "../../../../shared/constants/enums/index.js";
export interface AdmissionActor { userId: string; sessionId: string; securityVersion: number }
export interface AdmissionIdentity { id: string; role: UserRole; accountStatus: AccountStatus; verificationStatus: VerificationStatus; securityVersion: number }
export interface IAdmissionIdentityRepository {
  find(id: string, context?: ITransactionContext): Promise<AdmissionIdentity | null>;
  authorize(actor: AdmissionActor, roles: readonly UserRole[], context: ITransactionContext): Promise<void>;
  fenceStudent(user: AdmissionIdentity, context: ITransactionContext): Promise<void>;
  transition(user: AdmissionIdentity, next: VerificationStatus, context: ITransactionContext): Promise<void>;
}
