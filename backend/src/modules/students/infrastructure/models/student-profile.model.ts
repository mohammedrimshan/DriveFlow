import { Schema, model, type Model, type Types } from "mongoose";

import { RegistrationSource } from "../../../../shared/constants/enums/index.js";
import type { IStudentProfile } from "../../domain/entities/student-profile.entity.js";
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
import {
  registrationProgressSchema,
  studentReviewInformationSchema,
  type IStudentReviewInformationModel,
} from "../schemas/student-review.schema.js";

export interface IStudentProfileModel extends Omit<
  IStudentProfile,
  "id" | "userId" | "registeredBy" | "personalDetails" | "presentAddress" |
  "permanentAddress" | "selectedVehicleClassIds" | "reviewInformation"
> {
  userId: Types.ObjectId;
  registeredBy: Types.ObjectId | null;
  personalDetails: IStudentPersonalDetailsModel | null;
  presentAddress: IStudentPresentAddressModel | null;
  permanentAddress: IStudentAddressModel | null;
  selectedVehicleClassIds: Types.ObjectId[];
  reviewInformation: IStudentReviewInformationModel | null;
}

const studentProfileSchema = new Schema<IStudentProfileModel>({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  registrationSource: { type: String, enum: Object.values(RegistrationSource), required: true },
  registeredBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  personalDetails: { type: studentPersonalDetailsSchema, default: null },
  presentAddress: { type: studentPresentAddressSchema, default: null },
  permanentAddress: { type: studentAddressSchema, default: null },
  selectedVehicleClassIds: {
    type: [{ type: Schema.Types.ObjectId, ref: "MasterData" }],
    required: true,
    default: [],
  },
  registrationProgress: { type: registrationProgressSchema, required: true, default: {} },
  reviewInformation: { type: studentReviewInformationSchema, default: null },
  revision: { type: Number, required: true, default: 1, min: 1, validate: Number.isInteger },
}, { collection: "student_profiles", timestamps: true, versionKey: false, strict: "throw" });

studentProfileSchema.index({ userId: 1 }, { name: "uq_student_profiles_user", unique: true });
studentProfileSchema.index({ registeredBy: 1, createdAt: -1 }, { name: "idx_student_profiles_registrar" });

export const StudentProfileModel: Model<IStudentProfileModel> =
  model<IStudentProfileModel>("StudentProfile", studentProfileSchema);
