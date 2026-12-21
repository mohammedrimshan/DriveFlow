import type { PaymentMethod } from "../../../../shared/constants/enums/index.js";
export interface PaymentValues { amountMinor: number; method: PaymentMethod.CASH | PaymentMethod.UPI; paymentDate: string; receiptId: string }
export interface Payment {
  _id: string; admissionId: string; studentId: string; userId: string; currency: "INR";
  original: PaymentValues; effective: PaymentValues; revision: number;
  operationId: string; requestDigest: string; confirmedBy: string; confirmedAt: Date;
}
export interface PaymentCorrection {
  _id: string; paymentId: string; admissionId: string; operationId: string; requestDigest: string; revision: number;
  previous: PaymentValues; corrected: PaymentValues; reason: string; actorId: string; occurredAt: Date;
}
export interface Receipt {
  _id: string; admissionId: string; studentId: string; userId: string; uploaderId: string; operationId: string;
  purpose: "PAYMENT" | "CORRECTION";
  assetId: string; format: "jpg" | "png" | "pdf"; bytes: number; createdAt: Date; expiresAt: Date;
  attachedTo: string | null;
}
