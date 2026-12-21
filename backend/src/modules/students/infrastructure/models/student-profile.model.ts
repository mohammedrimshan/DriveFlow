import { Schema, model, type Model, type Types } from "mongoose";

import { RegistrationSource } from "../../../../shared/constants/enums/index.js";
import { StudentPaymentStatus } from "../../../../shared/constants/enums/student-payment-status.enum.js";
import { financialTermsSchema } from "../../../courses/infrastructure/schemas/course-financial-terms.schema.js";
import type { ICoursePackageSnapshot } from "../../../courses/domain/entities/course-package-snapshot.entity.js";
import { COURSE_PACKAGE_CONFIG } from "../../../../config/course-package.config.js";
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
  "permanentAddress" | "selectedVehicleClassIds" | "reviewInformation" | "originatingDraftId" | "courseSnapshot" | "payment"
> {
  userId: Types.ObjectId;
  registeredBy: Types.ObjectId | null;
  personalDetails: IStudentPersonalDetailsModel | null;
  presentAddress: IStudentPresentAddressModel | null;
  permanentAddress: IStudentAddressModel | null;
  selectedVehicleClassIds: Types.ObjectId[];
  reviewInformation: IStudentReviewInformationModel | null;
  originatingDraftId?: Types.ObjectId;
  courseSnapshot?: Omit<ICoursePackageSnapshot, "courseId" | "vehicleClasses"> & { courseId: Types.ObjectId; vehicleClasses: { id: Types.ObjectId; code: string; name: string }[] };
  payment?: { status: StudentPaymentStatus; confirmedByUserId: Types.ObjectId | null; confirmedAt: Date | null };
}

const snapshotReference = new Schema<NonNullable<IStudentProfileModel["courseSnapshot"]>["vehicleClasses"][number]>({ id: { type: Schema.Types.ObjectId, required: true }, code: { type: String, required: true }, name: { type: String, required: true } }, { _id: false, strict: "throw" });
const snapshotSchema = new Schema<NonNullable<IStudentProfileModel["courseSnapshot"]>>({ courseId: { type: Schema.Types.ObjectId, required: true }, code: { type: String, required: true }, name: { type: String, required: true },
  vehicleClasses: { type: [snapshotReference], required: true }, includesTheory: { type: Boolean, required: true },
  amountMinor: { type: Number, required: true, min: COURSE_PACKAGE_CONFIG.MIN_AMOUNT_MINOR, max: COURSE_PACKAGE_CONFIG.MAX_AMOUNT_MINOR, validate: Number.isSafeInteger },
  financialTerms: { type: financialTermsSchema, default: undefined },
  currency: { type: String, enum: [COURSE_PACKAGE_CONFIG.CURRENCY], required: true }, version: { type: Number, min: 1, required: true, validate: Number.isSafeInteger },
  capturedAt: { type: Date, required: true } }, { _id: false, strict: "throw" });
const paymentSchema = new Schema<NonNullable<IStudentProfileModel["payment"]>>({ status: { type: String, enum: Object.values(StudentPaymentStatus), required: true },
  confirmedByUserId: { type: Schema.Types.ObjectId, default: null }, confirmedAt: { type: Date, default: null } }, { _id: false, strict: "throw" });

const studentProfileSchema = new Schema<IStudentProfileModel>({
  originatingDraftId: { type: Schema.Types.ObjectId, immutable: true, default: undefined },
  courseSnapshot: { type: snapshotSchema, immutable: true, default: undefined, select: false },
  payment: { type: paymentSchema, default: undefined, select: false },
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
}, { collection: "student_profiles", timestamps: true, versionKey: false, strict: "throw", autoCreate: false, autoIndex: false });

studentProfileSchema.index({ userId: 1 }, { name: "uq_student_profiles_user", unique: true });
studentProfileSchema.index({ registeredBy: 1, createdAt: -1 }, { name: "idx_student_profiles_registrar" });
studentProfileSchema.index({ originatingDraftId: 1 }, { name: "uq_student_profiles_originating_draft", unique: true, partialFilterExpression: { originatingDraftId: { $type: "objectId" } } });

export const StudentProfileModel: Model<IStudentProfileModel> =
  model<IStudentProfileModel>("StudentProfile", studentProfileSchema);
