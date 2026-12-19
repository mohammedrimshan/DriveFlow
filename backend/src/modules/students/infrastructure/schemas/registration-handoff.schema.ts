import { Schema, type Types } from "mongoose";

import type { IRegistrationHandoff } from "../../domain/entities/student-registration-draft.entity.js";

export interface IRegistrationHandoffModel extends Omit<IRegistrationHandoff, "issuedByUserId"> {
  issuedByUserId: Types.ObjectId;
}

export const registrationHandoffSchema = new Schema<IRegistrationHandoffModel>({
  tokenHash: { type: String, required: true, select: false },
  issuedByUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  issuedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  consumedAt: { type: Date, default: null },
}, { _id: false, strict: "throw" });
