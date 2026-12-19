import { Schema } from "mongoose";

import type { IContactReplacement } from "../../domain/entities/profile-change-request.entity.js";

export const contactReplacementSchema = new Schema<IContactReplacement>({
  previousValue: { type: String, default: null },
  proposedValue: { type: String, required: true },
  baseSecurityVersion: { type: Number, required: true, min: 1, validate: Number.isInteger },
}, { _id: false, strict: "throw" });
