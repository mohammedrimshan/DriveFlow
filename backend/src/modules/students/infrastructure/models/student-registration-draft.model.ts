import { Schema, model, type Model, type Types } from "mongoose";
import { MOBILE_REGISTRATION_POLICY_VERSION } from "../../../../config/registration-draft.config.js";

import {
  RegistrationDraftStatus,
  RegistrationSource,
} from "../../../../shared/constants/enums/index.js";
import type { IStudentRegistrationDraft } from "../../domain/entities/student-registration-draft.entity.js";
import {
  registrationHandoffSchema,
  type IRegistrationHandoffModel,
} from "../schemas/registration-handoff.schema.js";
import {
  studentAddressSchema,
  studentPresentAddressSchema,
  type IStudentAddressModel,
  type IStudentPresentAddressModel,
} from "../schemas/student-address.schema.js";
import {
  studentPersonalDetailsSchema,
  type IStudentPersonalDetailsModel,
} from "../schemas/student-personal-details.schema.js";

export interface IStudentRegistrationDraftModel extends Omit<
  IStudentRegistrationDraft,
  "id" | "createdByUserId" | "personalDetails" | "presentAddress" | "permanentAddress" |
  "selectedVehicleClassIds" | "handoffInformation" | "activatedUserId" | "verifiedContacts" | "verifiedMobile" | "selectedCourse"
> {
  createdByUserId: Types.ObjectId | null;
  personalDetails: IStudentPersonalDetailsModel | null;
  presentAddress: IStudentPresentAddressModel | null;
  permanentAddress: IStudentAddressModel | null;
  selectedVehicleClassIds: Types.ObjectId[];
  handoffInformation: IRegistrationHandoffModel | null;
  activatedUserId: Types.ObjectId | null;
  verifiedContacts: {
    sessionId: Types.ObjectId;
    verifiedAt: Date;
    expiresAt: Date;
  } | null;
  verifiedMobile?: { sessionId: Types.ObjectId; verifiedAt: Date; expiresAt: Date; phone: string; phoneRevision: number } | null;
  selectedCourse?: { id: Types.ObjectId; version: number } | null;
}

const verifiedContactsSchema = new Schema<NonNullable<IStudentRegistrationDraftModel["verifiedContacts"]>>({
  sessionId: { type: Schema.Types.ObjectId, ref: "RegistrationDraftSession", required: true },
  verifiedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
}, { _id: false, strict: "throw" });

const studentRegistrationDraftSchema = new Schema<IStudentRegistrationDraftModel>({
  policyVersion: { type: Number, enum: [MOBILE_REGISTRATION_POLICY_VERSION], default: undefined, immutable: true },
  authorizationFence: { type: Number, default: undefined, min: 0, validate: Number.isSafeInteger },
  verifiedMobile: { type: new Schema<NonNullable<IStudentRegistrationDraftModel["verifiedMobile"]>>({ sessionId: { type: Schema.Types.ObjectId, required: true }, verifiedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true }, phone: { type: String, required: true }, phoneRevision: { type: Number, min: 0, required: true, validate: Number.isSafeInteger } }, { _id: false, strict: "throw" }), default: undefined },
  selectedCourse: { type: new Schema<NonNullable<IStudentRegistrationDraftModel["selectedCourse"]>>({ id: { type: Schema.Types.ObjectId, required: true }, version: { type: Number, required: true, min: 1, validate: Number.isSafeInteger } }, { _id: false, strict: "throw" }), default: undefined },
  registrationSource: {
    type: String,
    enum: [RegistrationSource.SELF, RegistrationSource.STAFF_ASSISTED],
    required: true,
  },
  createdByUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  status: { type: String, enum: Object.values(RegistrationDraftStatus), required: true },
  proposedEmail: { type: String, default: null },
  proposedPhone: { type: String, default: null },
  emailVerificationRevision: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
  phoneVerificationRevision: { type: Number, required: true, default: 0, min: 0, validate: Number.isSafeInteger },
  verifiedContacts: { type: verifiedContactsSchema, default: null },
  personalDetails: { type: studentPersonalDetailsSchema, default: null },
  presentAddress: { type: studentPresentAddressSchema, default: null },
  permanentAddress: { type: studentAddressSchema, default: null },
  selectedVehicleClassIds: {
    type: [{ type: Schema.Types.ObjectId, ref: "MasterData" }],
    required: true,
    default: [],
  },
  handoffInformation: { type: registrationHandoffSchema, default: null },
  activatedUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  activatedAt: { type: Date, default: null },
  revision: { type: Number, required: true, min: 1, validate: Number.isInteger },
  expiresAt: { type: Date, required: true },
  purgeAt: { type: Date, required: true },
}, { collection: "student_registration_drafts", timestamps: true, versionKey: false, strict: "throw", autoCreate: false, autoIndex: false });

studentRegistrationDraftSchema.index(
  { createdByUserId: 1, status: 1, updatedAt: -1 },
  { name: "idx_registration_drafts_staff_status" },
);
studentRegistrationDraftSchema.index(
  { "handoffInformation.tokenHash": 1 },
  {
    name: "uq_registration_draft_handoff",
    unique: true,
    partialFilterExpression: { "handoffInformation.tokenHash": { $type: "string" } },
  },
);
studentRegistrationDraftSchema.index(
  { activatedUserId: 1 },
  {
    name: "uq_registration_draft_activated_user",
    unique: true,
    partialFilterExpression: { activatedUserId: { $type: "objectId" } },
  },
);
studentRegistrationDraftSchema.index({ purgeAt: 1 }, { name: "ttl_registration_drafts", expireAfterSeconds: 0 });

export const StudentRegistrationDraftModel: Model<IStudentRegistrationDraftModel> =
  model<IStudentRegistrationDraftModel>("StudentRegistrationDraft", studentRegistrationDraftSchema);
