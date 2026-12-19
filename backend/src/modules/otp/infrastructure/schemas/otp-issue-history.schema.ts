import { Schema } from "mongoose";

import type { IOtpIssueHistoryEntry } from "../../domain/entities/otp-challenge.entity.js";

export const otpIssueHistorySchema = new Schema<IOtpIssueHistoryEntry>({
  generation: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  requestIdDigest: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
  outcome: { type: String, required: true, enum: ["pending", "accepted", "failed", "uncertain", "invalidated"] },
  occurredAt: { type: Date, required: true },
}, { _id: false, strict: "throw" });
