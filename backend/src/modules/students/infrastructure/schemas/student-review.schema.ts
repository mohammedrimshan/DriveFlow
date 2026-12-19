import { Schema, type Types } from "mongoose";

import { ReviewAction } from "../../../../shared/constants/enums/index.js";
import type { IReviewEvent } from "../../domain/entities/review-event.entity.js";
import type {
  IRegistrationProgress,
  IStudentReviewInformation,
} from "../../domain/entities/student-profile.entity.js";

export interface IReviewEventModel
  extends Omit<IReviewEvent, "id" | "actorUserId" | "previousReviewerId" | "newReviewerId"> {
  _id: Types.ObjectId;
  actorUserId: Types.ObjectId | null;
  previousReviewerId: Types.ObjectId | null;
  newReviewerId: Types.ObjectId | null;
}

export interface IStudentReviewInformationModel
  extends Omit<IStudentReviewInformation, "assignedReviewerId" | "reviewedByUserId" | "history"> {
  assignedReviewerId: Types.ObjectId | null;
  reviewedByUserId: Types.ObjectId | null;
  history: IReviewEventModel[];
}

const nullableUserReference = { type: Schema.Types.ObjectId, ref: "User", default: null } as const;

export const reviewEventSchema = new Schema<IReviewEventModel>({
  _id: { type: Schema.Types.ObjectId, required: true },
  action: { type: String, enum: Object.values(ReviewAction), required: true },
  actorUserId: nullableUserReference,
  reviewedRevision: { type: Number, required: true, min: 1, validate: Number.isInteger },
  reason: { type: String, default: null },
  previousReviewerId: nullableUserReference,
  newReviewerId: nullableUserReference,
  occurredAt: { type: Date, required: true },
}, { _id: false, strict: "throw" });

export const studentReviewInformationSchema = new Schema<IStudentReviewInformationModel>({
  submittedAt: { type: Date, required: true },
  assignedReviewerId: nullableUserReference,
  reviewStartedAt: { type: Date, default: null },
  reviewedByUserId: nullableUserReference,
  reviewedAt: { type: Date, default: null },
  reviewedRevision: { type: Number, min: 1, default: null, validate: (value: number | null) => value === null || Number.isInteger(value) },
  rejectionReason: { type: String, default: null },
  history: { type: [reviewEventSchema], required: true, default: [] },
}, { _id: false, strict: "throw" });

export const registrationProgressSchema = new Schema<IRegistrationProgress>({
  personalDetailsCompleted: { type: Boolean, required: true, default: false },
  addressDetailsCompleted: { type: Boolean, required: true, default: false },
  vehicleClassesCompleted: { type: Boolean, required: true, default: false },
}, { _id: false, strict: "throw" });
