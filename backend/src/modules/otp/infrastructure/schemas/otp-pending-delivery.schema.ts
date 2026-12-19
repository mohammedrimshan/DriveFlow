import { Schema } from "mongoose";

import type { IPendingOtpDelivery } from "../../domain/entities/otp-challenge.entity.js";

export const otpPendingDeliverySchema = new Schema<IPendingOtpDelivery>({
  generation: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  requestIdDigest: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
  dispatchOwnerDigest: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
  otpHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
  reservedAt: { type: Date, required: true },
  deliveryExpiresAt: { type: Date, required: true },
}, { _id: false, strict: "throw" });
