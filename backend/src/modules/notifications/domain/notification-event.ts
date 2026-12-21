import type { ITransactionContext } from "../../../shared/interfaces/transaction-context.interface.js";
export type NotificationEventType = "ADMISSION_APPROVED" | "ADMISSION_REJECTED" | "ADMISSION_REOPENED" | "PAYMENT_CONFIRMED" | "PAYMENT_CORRECTED" |
  "INSTALLMENT_REMINDER" | "INSTALLMENT_DUE" | "CLASS_PAYMENT_RESTRICTED" | "CLASS_PAYMENT_RESTORED";
export interface NotificationEvent { _id: string; type: NotificationEventType; admissionId: string; userId: string; occurredAt: Date; revision: number; audience: "STUDENT_AND_AUTHORIZED_STAFF" }
export interface INotificationOutbox { append(event: NotificationEvent, context: ITransactionContext): Promise<void> }
