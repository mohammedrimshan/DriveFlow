import { Schema, model, type Model } from "mongoose";

import { OtpRateLimitScope, OtpRateLimitType } from "../../../../shared/constants/enums/index.js";
import type { IOtpRateLimit } from "../../domain/entities/otp-rate-limit.entity.js";

export interface IOtpRateLimitModel extends Omit<IOtpRateLimit, "id" | "eventTimestamps"> {
  eventTimestamps: Date[];
}

const otpRateLimitSchema = new Schema<IOtpRateLimitModel>({
  scopeType: { type: String, enum: Object.values(OtpRateLimitScope), required: true },
  scopeKey: { type: String, required: true, select: false },
  limitType: { type: String, enum: Object.values(OtpRateLimitType), required: true },
  eventTimestamps: { type: [Date], required: true, default: [] },
  cycleSendCount: { type: Number, required: true, default: 0, min: 0, validate: Number.isInteger },
  nextAllowedAt: { type: Date, default: null },
  blockedUntil: { type: Date, default: null },
  purgeAt: { type: Date, required: true },
}, { collection: "otp_rate_limits", timestamps: true, versionKey: false, strict: "throw" });

otpRateLimitSchema.index(
  { scopeType: 1, scopeKey: 1, limitType: 1 },
  { name: "uq_otp_rate_limit_bucket", unique: true },
);
otpRateLimitSchema.index({ purgeAt: 1 }, { name: "ttl_otp_rate_limits", expireAfterSeconds: 0 });

export const OtpRateLimitModel: Model<IOtpRateLimitModel> =
  model<IOtpRateLimitModel>("OtpRateLimit", otpRateLimitSchema);
