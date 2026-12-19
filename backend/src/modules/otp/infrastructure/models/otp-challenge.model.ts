import { Schema, model, type Model, type Types } from "mongoose";

import {
  OtpChannel,
  OtpPurpose,
  OtpStatus,
  OtpSubjectType,
} from "../../../../shared/constants/enums/index.js";
import type { IOtpChallenge } from "../../domain/entities/otp-challenge.entity.js";
import { otpDeliveryInformationSchema } from "../schemas/otp-delivery-information.schema.js";

export interface IOtpChallengeModel extends Omit<IOtpChallenge, "id" | "subjectId"> {
  subjectId: Types.ObjectId;
}

const otpChallengeSchema = new Schema<IOtpChallengeModel>({
  purpose: { type: String, enum: Object.values(OtpPurpose), required: true },
  channel: { type: String, enum: Object.values(OtpChannel), required: true },
  destination: { type: String, required: true },
  subjectType: { type: String, enum: Object.values(OtpSubjectType), required: true },
  subjectId: { type: Schema.Types.ObjectId, required: true },
  bindingDigest: { type: String, required: true, select: false },
  otpHash: { type: String, default: null, select: false },
  status: { type: String, enum: Object.values(OtpStatus), required: true },
  failedAttempts: { type: Number, required: true, default: 0, min: 0, validate: Number.isInteger },
  deliveryInformation: { type: otpDeliveryInformationSchema, default: null },
  deliveryExpiresAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  verifiedAt: { type: Date, default: null },
  proofExpiresAt: { type: Date, default: null },
  consumedAt: { type: Date, default: null },
  purgeAt: { type: Date, required: true },
}, { collection: "otp_challenges", timestamps: true, versionKey: false, strict: "throw" });

otpChallengeSchema.index(
  { subjectType: 1, subjectId: 1, purpose: 1, channel: 1 },
  {
    name: "uq_otp_live_challenge_channel",
    unique: true,
    partialFilterExpression: {
      status: { $in: [OtpStatus.PENDING_DELIVERY, OtpStatus.ACTIVE, OtpStatus.VERIFIED] },
    },
  },
);
otpChallengeSchema.index({ purgeAt: 1 }, { name: "ttl_otp_challenges", expireAfterSeconds: 0 });

export const OtpChallengeModel: Model<IOtpChallengeModel> =
  model<IOtpChallengeModel>("OtpChallenge", otpChallengeSchema);
