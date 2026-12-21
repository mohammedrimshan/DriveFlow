import { Schema, model, type Model, type Types } from "mongoose";

import { COURSE_PACKAGE_CONFIG as config } from "../../../../config/course-package.config.js";
import type { ICoursePackage } from "../../domain/entities/course-package.entity.js";
import { financialTermsSchema } from "../schemas/course-financial-terms.schema.js";
import { normalizeCourseCode } from "../../domain/services/course-package-policy.js";

export interface ICoursePackageModel extends Omit<ICoursePackage,
  "id" | "vehicleClassIds" | "createdByUserId" | "updatedByUserId"> {
  vehicleClassIds: Types.ObjectId[];
  createdByUserId: Types.ObjectId;
  updatedByUserId: Types.ObjectId;
}

const coursePackageSchema = new Schema<ICoursePackageModel>({
  code: { type: String, required: true, immutable: true, minlength: config.MIN_CODE_LENGTH,
    maxlength: config.MAX_CODE_LENGTH, validate: (value: string) => normalizeCourseCode(value) === value },
  name: { type: String, required: true, trim: true, minlength: config.MIN_NAME_LENGTH, maxlength: config.MAX_NAME_LENGTH },
  description: { type: String, trim: true, maxlength: config.MAX_DESCRIPTION_LENGTH, default: null },
  vehicleClassIds: {
    type: [{ type: Schema.Types.ObjectId, ref: "MasterData", required: true }],
    required: true, default: undefined,
    validate: (ids: Types.ObjectId[]) => Array.isArray(ids) && ids.length >= config.MIN_VEHICLE_CLASS_COUNT &&
      ids.length <= config.MAX_VEHICLE_CLASS_COUNT && ids.every((id) => id != null) &&
      new Set(ids.map((id) => id.toHexString())).size === ids.length,
  },
  includesTheory: { type: Boolean, required: true },
  amountMinor: { type: Number, required: true, min: config.MIN_AMOUNT_MINOR, max: config.MAX_AMOUNT_MINOR,
    validate: Number.isSafeInteger },
  financialTerms: { type: financialTermsSchema, default: undefined },
  currency: { type: String, required: true, enum: [config.CURRENCY], immutable: true, default: config.CURRENCY },
  version: { type: Number, required: true, min: config.INITIAL_VERSION, default: config.INITIAL_VERSION,
    validate: Number.isSafeInteger },
  submissionFence: { type: Number, required: true, min: config.INITIAL_SUBMISSION_FENCE,
    default: config.INITIAL_SUBMISSION_FENCE, validate: Number.isSafeInteger },
  isActive: { type: Boolean, required: true, default: config.INITIAL_IS_ACTIVE },
  createdByUserId: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  updatedByUserId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  createdAt: { type: Date, required: true, immutable: true },
  updatedAt: { type: Date, required: true },
}, { collection: "course_packages", timestamps: true, versionKey: false, strict: "throw", autoCreate: false, autoIndex: false });

coursePackageSchema.index({ code: 1 }, { name: "uq_course_packages_code", unique: true });
coursePackageSchema.index({ name: 1, _id: 1 }, { name: "idx_course_packages_name" });
coursePackageSchema.index({ isActive: 1, name: 1, _id: 1 }, { name: "idx_course_packages_active_name" });

export const CoursePackageModel: Model<ICoursePackageModel> = model<ICoursePackageModel>("CoursePackage", coursePackageSchema);
