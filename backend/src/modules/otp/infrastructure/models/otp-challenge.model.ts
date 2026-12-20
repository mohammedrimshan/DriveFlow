import { Schema, model, type Model, type Types } from "mongoose";

import { OTP_CONFIG, REVISED_OTP_VERSIONS } from "../../../../config/otp.config.js";
import {
  OtpChannel,
  OtpPurpose,
  OtpStatus,
  OtpSubjectType,
} from "../../../../shared/constants/enums/index.js";
import type { IOtpChallenge, IPendingOtpDelivery, IOtpIssueHistoryEntry, IRevisedOtpChallenge } from "../../domain/entities/otp-challenge.entity.js";
import { otpDeliveryInformationSchema } from "../schemas/otp-delivery-information.schema.js";
import { otpPendingDeliverySchema } from "../schemas/otp-pending-delivery.schema.js";
import { otpIssueHistorySchema } from "../schemas/otp-issue-history.schema.js";

// The physical collection contains both unversioned legacy rows and revised rows.
// The mapper requires every revised field before returning a revised domain entity.
export interface IOtpChallengeModel extends Omit<IOtpChallenge, "id" | "subjectId" | "policyVersion" | "bindingVersion"> {
  subjectId: Types.ObjectId;
  policyVersion?: typeof REVISED_OTP_VERSIONS.POLICY;
  bindingVersion?: typeof REVISED_OTP_VERSIONS.BINDING;
  generation?: number;
  nextGeneration?: number;
  revision?: number;
  operationBindingRevision?: number;
  authorizationExpiresAt?: Date;
  pendingDelivery?: IPendingOtpDelivery | null;
  issueHistory?: IOtpIssueHistoryEntry[];
}

export type IRevisedOtpChallengeModel = Omit<IRevisedOtpChallenge, "id" | "subjectId" | "issueHistory"> & {
  subjectId: Types.ObjectId;
  issueHistory: IOtpIssueHistoryEntry[];
};

function requiredForRevised(this: unknown): boolean {
  return typeof this === "object" && this !== null && "policyVersion" in this &&
    this.policyVersion === REVISED_OTP_VERSIONS.POLICY;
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
  policyVersion: { type: Number, enum: [REVISED_OTP_VERSIONS.POLICY] },
  bindingVersion: { type: Number, enum: [REVISED_OTP_VERSIONS.BINDING], required: requiredForRevised },
  generation: { type: Number, min: 0, validate: Number.isSafeInteger, required: requiredForRevised },
  nextGeneration: { type: Number, min: 1, validate: Number.isSafeInteger, required: requiredForRevised },
  revision: { type: Number, min: 1, validate: Number.isSafeInteger, required: requiredForRevised },
  operationBindingRevision: { type: Number, min: 0, validate: Number.isSafeInteger, required: requiredForRevised },
  authorizationExpiresAt: { type: Date, required: requiredForRevised },
  pendingDelivery: { type: otpPendingDeliverySchema, select: false },
  issueHistory: {
    type: [otpIssueHistorySchema], default: undefined, select: false, required: requiredForRevised,
    validate: (entries: IOtpIssueHistoryEntry[]) => entries.length <= OTP_CONFIG.MAX_ISSUE_HISTORY_ENTRIES,
  },
}, { collection: "otp_challenges", timestamps: true, versionKey: false, strict: "throw", autoCreate: false, autoIndex: false });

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
otpChallengeSchema.index(
  { subjectType: 1, subjectId: 1, purpose: 1, channel: 1, bindingDigest: 1 },
  {
    name: "uq_otp_operation_binding_v2",
    unique: true,
    partialFilterExpression: { policyVersion: REVISED_OTP_VERSIONS.POLICY },
  },
);
otpChallengeSchema.index({ purgeAt: 1 }, { name: "ttl_otp_challenges", expireAfterSeconds: 0 });

export const OtpChallengeModel: Model<IOtpChallengeModel> =
  model<IOtpChallengeModel>("OtpChallenge", otpChallengeSchema);
