import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { Payment, PaymentCorrection, Receipt } from "../entities/payment.entity.js";
export interface IPaymentRepository {
  find(id: string, context?: ITransactionContext): Promise<Payment | null>;
  findOperation(admissionId: string, operationId: string, context: ITransactionContext): Promise<Payment | null>;
  findCorrection(admissionId: string, operationId: string, context: ITransactionContext): Promise<PaymentCorrection | null>;
  list(admissionId: string, page: number, limit: number): Promise<Payment[]>;
  corrections(paymentId: string, page: number, limit: number): Promise<PaymentCorrection[]>;
  create(payment: Payment, context: ITransactionContext): Promise<void>;
  correct(current: Payment, correction: PaymentCorrection, context: ITransactionContext): Promise<void>;
  expiredStaged(now: Date, limit: number): Promise<Receipt[]>;
  createReceipt(receipt: Receipt, context: ITransactionContext): Promise<void>;
  receipt(id: string, context?: ITransactionContext): Promise<Receipt | null>;
  attach(receipt: Receipt, paymentId: string, now: Date, context: ITransactionContext): Promise<void>;
}
