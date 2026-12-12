import { Schema, model, type Model, type Types } from "mongoose";

import {
  ErrorMessage,
  ProfileChangeRequestStatus,
  ProfileChangeRequestType,
} from "../../../../shared/constants/enums/index.js";
import type { IProfileChangeRequest } from "../../domain/entities/profile-change-request.entity.js";
import { contactReplacementSchema } from "../schemas/contact-replacement.schema.js";
import {
  profileFieldChangeSchema,
  type IProfileFieldChangeModel,
} from "../schemas/profile-field-change.schema.js";
import { reviewEventSchema, type IReviewEventModel } from "../schemas/student-review.schema.js";

export interface IProfileChangeRequestModel extends Omit<
  IProfileChangeRequest,
  "id" | "studentProfileId" | "requestedByUserId" | "assignedReviewerId" |
  "reviewedByUserId" | "changes" | "reviewHistory"
> {
  studentProfileId: Types.ObjectId;
  requestedByUserId: Types.ObjectId;
  assignedReviewerId: Types.ObjectId | null;
  reviewedByUserId: Types.ObjectId | null;
  changes: IProfileFieldChangeModel[];
  reviewHistory: IReviewEventModel[];
}

const profileChangeRequestSchema = new Schema<IProfileChangeRequestModel>({
  studentProfileId: { type: Schema.Types.ObjectId, ref: "StudentProfile", required: true },
  requestedByUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  requestType: {
    type: String,
    enum: Object.values(ProfileChangeRequestType),
    required: true,
    validate: {
      validator(this: unknown, value: ProfileChangeRequestType): boolean {
        if (typeof this !== "object" || this === null || !("changes" in this) ||
          !Array.isArray(this.changes) || !("contactReplacement" in this)) {
          return false;
        }

        if (value === ProfileChangeRequestType.PROFILE_DETAILS) {
          return this.contactReplacement === null && this.changes.length > 0;
        }

        return this.contactReplacement != null && this.changes.length === 0;
      },
      message: ErrorMessage.VALIDATION_FAILED,
    },
  },
  status: { type: String, enum: Object.values(ProfileChangeRequestStatus), required: true },
  changes: { type: [profileFieldChangeSchema], required: true, default: [] },
  contactReplacement: { type: contactReplacementSchema, default: null },
  baseProfileRevision: { type: Number, required: true, min: 1, validate: Number.isInteger },
  reason: { type: String, required: true, trim: true },
  assignedReviewerId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  reviewStartedAt: { type: Date, default: null },
  reviewedByUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  reviewedAt: { type: Date, default: null },
  reviewReason: { type: String, default: null },
  authorizedAt: { type: Date, default: null },
  confirmationExpiresAt: { type: Date, default: null },
  submittedAt: { type: Date, required: true },
  appliedAt: { type: Date, default: null },
  cancelledAt: { type: Date, default: null },
  reviewHistory: { type: [reviewEventSchema], required: true, default: [] },
}, { collection: "profile_change_requests", timestamps: true, versionKey: false, strict: "throw" });

profileChangeRequestSchema.index(
  { studentProfileId: 1 },
  {
    name: "uq_active_profile_change_request",
    unique: true,
    partialFilterExpression: {
      status: { $in: [
        ProfileChangeRequestStatus.PENDING,
        ProfileChangeRequestStatus.UNDER_REVIEW,
        ProfileChangeRequestStatus.AWAITING_CONFIRMATION,
      ] },
    },
  },
);
profileChangeRequestSchema.index(
  { studentProfileId: 1, createdAt: -1 },
  { name: "idx_profile_change_history" },
);
profileChangeRequestSchema.index(
  { status: 1, submittedAt: 1 },
  { name: "idx_profile_change_review_queue" },
);

export const ProfileChangeRequestModel: Model<IProfileChangeRequestModel> =
  model<IProfileChangeRequestModel>("ProfileChangeRequest", profileChangeRequestSchema);
