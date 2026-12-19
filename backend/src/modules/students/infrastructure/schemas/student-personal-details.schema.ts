import { Schema, type Types } from "mongoose";

import {
  BloodGroup,
  Gender,
  RelationType,
} from "../../../../shared/constants/enums/index.js";
import type { IStudentPersonalDetails } from "../../domain/entities/student-personal-details.entity.js";

export interface IStudentPersonalDetailsModel
  extends Omit<IStudentPersonalDetails, "countryOfBirthId" | "qualificationId"> {
  countryOfBirthId: Types.ObjectId;
  qualificationId: Types.ObjectId;
}

export const studentPersonalDetailsSchema = new Schema<IStudentPersonalDetailsModel>({
  firstName: { type: String, required: true },
  middleName: { type: String, default: null },
  lastName: { type: String, default: null },
  relationshipType: { type: String, enum: Object.values(RelationType), required: true },
  relatedPersonName: { type: String, required: true },
  gender: { type: String, enum: Object.values(Gender), required: true },
  dateOfBirth: { type: Date, required: true },
  placeOfBirth: { type: String, default: null },
  countryOfBirthId: { type: Schema.Types.ObjectId, ref: "Location", required: true },
  qualificationId: { type: Schema.Types.ObjectId, ref: "MasterData", required: true },
  bloodGroup: { type: String, enum: Object.values(BloodGroup), required: true },
  landlineNumber: { type: String, default: null },
  emergencyContactNumber: { type: String, default: null },
  identificationMark1: { type: String, default: null },
  identificationMark2: { type: String, default: null },
}, { _id: false, strict: "throw" });
