import { Schema } from "mongoose";

import type { IOtpDeliveryInformation } from "../../domain/entities/otp-challenge.entity.js";

export const otpDeliveryInformationSchema = new Schema<IOtpDeliveryInformation>({
  providerMessageId: { type: String, default: null },
  acceptedAt: { type: Date, default: null },
  failedAt: { type: Date, default: null },
}, { _id: false, strict: "throw" });
