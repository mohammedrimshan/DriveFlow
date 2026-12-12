import { Schema, Types } from "mongoose";

import {
  AddressMode,
  ErrorMessage,
  ResidenceType,
} from "../../../../shared/constants/enums/index.js";
import type {
  IBaseStudentAddress,
  IResidenceDuration,
} from "../../domain/entities/student-address.entity.js";

export interface IStudentAddressModel extends Omit<IBaseStudentAddress, "countryId"> {
  countryId: Types.ObjectId;
  mode: AddressMode;
  stateId?: Types.ObjectId;
  districtId?: Types.ObjectId;
  subDistrictId?: Types.ObjectId;
  localityId?: Types.ObjectId;
  stateName?: string;
  districtName?: string;
  subDistrictName?: string;
  localityName?: string;
}

export interface IStudentPresentAddressModel extends IStudentAddressModel {
  residenceDuration: IResidenceDuration;
}

type StructuredAddress = {
  mode: AddressMode.MASTER_DATA;
  stateId: Types.ObjectId;
  districtId: Types.ObjectId;
  subDistrictId: Types.ObjectId;
  localityId: Types.ObjectId;
};

type ManualAddress = {
  mode: AddressMode.MANUAL;
  stateName: string;
  districtName: string;
  subDistrictName: string;
  localityName: string;
};

type AddressVariantFields = { [Field in "mode" | "stateId" | "districtId" | "subDistrictId" |
  "localityId" | "stateName" | "districtName" | "subDistrictName" | "localityName"]?: unknown };

export function isStructuredAddress(address: AddressVariantFields): address is StructuredAddress {
  return address.mode === AddressMode.MASTER_DATA &&
    address.stateId instanceof Types.ObjectId &&
    address.districtId instanceof Types.ObjectId &&
    address.subDistrictId instanceof Types.ObjectId &&
    address.localityId instanceof Types.ObjectId &&
    address.stateName === undefined &&
    address.districtName === undefined &&
    address.subDistrictName === undefined &&
    address.localityName === undefined;
}

export function isManualAddress(address: AddressVariantFields): address is ManualAddress {
  return address.mode === AddressMode.MANUAL &&
    typeof address.stateName === "string" && address.stateName.trim().length > 0 &&
    typeof address.districtName === "string" && address.districtName.trim().length > 0 &&
    typeof address.subDistrictName === "string" && address.subDistrictName.trim().length > 0 &&
    typeof address.localityName === "string" && address.localityName.trim().length > 0 &&
    address.stateId === undefined &&
    address.districtId === undefined &&
    address.subDistrictId === undefined &&
    address.localityId === undefined;
}

const residenceDurationSchema = new Schema<IResidenceDuration>({
  years: { type: Number, required: true, min: 0, validate: Number.isInteger },
  months: { type: Number, required: true, min: 0, max: 11, validate: Number.isInteger },
}, { _id: false, strict: "throw" });

const locationReference = { type: Schema.Types.ObjectId, ref: "Location" } as const;

const addressFields = {
  mode: {
    type: String,
    enum: Object.values(AddressMode),
    required: true,
    validate: {
      validator(this: unknown): boolean {
        return typeof this === "object" && this !== null && "mode" in this &&
          (isStructuredAddress(this) || isManualAddress(this));
      },
      message: ErrorMessage.VALIDATION_FAILED,
    },
  },
  countryId: { ...locationReference, required: true },
  residenceType: { type: String, enum: Object.values(ResidenceType), required: true },
  addressLine1: { type: String, required: true },
  addressLine2: { type: String, default: null },
  addressLine3: { type: String, default: null },
  pincode: { type: String, required: true, match: /^[0-9]{6}$/ },
  stateId: locationReference,
  districtId: locationReference,
  subDistrictId: locationReference,
  localityId: locationReference,
  stateName: String,
  districtName: String,
  subDistrictName: String,
  localityName: String,
};

export const studentAddressSchema: Schema<IStudentAddressModel> = new Schema<IStudentAddressModel>(
  addressFields,
  { _id: false, strict: "throw" },
);

export const studentPresentAddressSchema: Schema<IStudentPresentAddressModel> = new Schema<IStudentPresentAddressModel>({
  ...addressFields,
  residenceDuration: { type: residenceDurationSchema, required: true },
}, { _id: false, strict: "throw" });
