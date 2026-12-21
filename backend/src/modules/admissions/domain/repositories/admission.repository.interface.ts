import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { Admission } from "../entities/admission.entity.js";
export interface IAdmissionRepository {
  create(admission: Admission, context: ITransactionContext): Promise<void>;
  find(id: string, context?: ITransactionContext): Promise<Admission | null>;
  findByUser(userId: string, context?: ITransactionContext): Promise<Admission | null>;
  list(page: number, limit: number): Promise<Admission[]>;
  replace(current: Admission, next: Admission, context: ITransactionContext): Promise<void>;
}
