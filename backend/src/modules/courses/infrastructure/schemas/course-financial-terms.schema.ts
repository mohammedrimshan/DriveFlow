import { Schema } from "mongoose";
import type { CourseFinancialTerms } from "../../domain/services/course-financial-terms.js";

const allowance = new Schema({ count: { type: Number, required: true }, durationMinutes: { type: Number, default: null } }, { _id: false, strict: "throw" });
const installment = new Schema({ completedSessions: { type: Number, required: true }, amountMinor: { type: Number, required: true } }, { _id: false, strict: "throw" });
const charges = new Schema({ extraCarMinor: { type: Number, required: true }, extraHPracticeMinor: { type: Number, required: true },
  extraMotorcycleMinor: { type: Number, required: true }, extraMotorcycleDurationMinutes: { type: Number, default: null }, retestMinor: { type: Number, required: true } }, { _id: false, strict: "throw" });

export const financialTermsSchema = new Schema<CourseFinancialTerms>({
  version: { type: Number, enum: [1], required: true },
  mode: { type: String, enum: ["FULL_TRAINING", "LIMITED_PRACTICE", "LICENSE_ONLY"], required: true },
  minimumAdvanceMinor: { type: Number, required: true },
  car: { type: allowance, required: true }, hPractice: { type: allowance, required: true }, motorcycle: { type: allowance, required: true },
  installments: { type: [installment], required: true, default: undefined },
  additionalCharges: { type: charges, required: true }, drivingTestRequiresFullPayment: { type: Boolean, required: true },
}, { _id: false, strict: "throw" });
