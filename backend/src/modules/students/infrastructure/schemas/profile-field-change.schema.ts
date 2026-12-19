import { Schema, Types } from "mongoose";
import { z } from "zod";

import {
  AddressMode,
  ErrorMessage,
  Gender,
  ProfileChangeField,
  RelationType,
  ResidenceType,
} from "../../../../shared/constants/enums/index.js";
import type { ProfileChangeFieldValueMap } from "../../domain/entities/profile-change-request.entity.js";
import type {
  IStudentAddressModel,
  IStudentPresentAddressModel,
} from "./student-address.schema.js";

type FieldValueMap = Omit<
  ProfileChangeFieldValueMap,
  | ProfileChangeField.COUNTRY_OF_BIRTH
  | ProfileChangeField.PRESENT_ADDRESS
  | ProfileChangeField.PERMANENT_ADDRESS
  | ProfileChangeField.VEHICLE_CLASSES
> & {
  [ProfileChangeField.COUNTRY_OF_BIRTH]: Types.ObjectId;
  [ProfileChangeField.PRESENT_ADDRESS]: IStudentPresentAddressModel;
  [ProfileChangeField.PERMANENT_ADDRESS]: IStudentAddressModel;
  [ProfileChangeField.VEHICLE_CLASSES]: Types.ObjectId[];
};

export type IProfileFieldChangeModel = {
  [Field in ProfileChangeField]: {
    field: Field;
    previousValue: FieldValueMap[Field];
    proposedValue: FieldValueMap[Field];
  };
}[ProfileChangeField];

const objectId = z.instanceof(Types.ObjectId);
const nonemptyString = z.string().refine((value) => value.trim().length > 0);
const baseAddress = {
  countryId: objectId,
  residenceType: z.enum(ResidenceType),
  addressLine1: nonemptyString,
  addressLine2: z.string().nullable(),
  addressLine3: z.string().nullable(),
  pincode: z.string().regex(/^[0-9]{6}$/),
};

const structuredAddress = {
  ...baseAddress,
  mode: z.literal(AddressMode.MASTER_DATA),
  stateId: objectId,
  districtId: objectId,
  subDistrictId: objectId,
  localityId: objectId,
};

const manualAddress = {
  ...baseAddress,
  mode: z.literal(AddressMode.MANUAL),
  stateName: nonemptyString,
  districtName: nonemptyString,
  subDistrictName: nonemptyString,
  localityName: nonemptyString,
};

const residenceDuration = z.strictObject({
  years: z.number().int().nonnegative(),
  months: z.number().int().min(0).max(11),
});

const valueSchemas = {
  [ProfileChangeField.FIRST_NAME]: nonemptyString,
  [ProfileChangeField.MIDDLE_NAME]: z.string().nullable(),
  [ProfileChangeField.LAST_NAME]: z.string().nullable(),
  [ProfileChangeField.RELATIONSHIP_TYPE]: z.enum(RelationType),
  [ProfileChangeField.RELATED_PERSON_NAME]: nonemptyString,
  [ProfileChangeField.GENDER]: z.enum(Gender),
  [ProfileChangeField.DATE_OF_BIRTH]: z.date(),
  [ProfileChangeField.PLACE_OF_BIRTH]: z.string().nullable(),
  [ProfileChangeField.COUNTRY_OF_BIRTH]: objectId,
  [ProfileChangeField.IDENTIFICATION_MARK_1]: z.string().nullable(),
  [ProfileChangeField.IDENTIFICATION_MARK_2]: z.string().nullable(),
  [ProfileChangeField.PRESENT_ADDRESS]: z.discriminatedUnion("mode", [
    z.strictObject({ ...structuredAddress, residenceDuration }),
    z.strictObject({ ...manualAddress, residenceDuration }),
  ]),
  [ProfileChangeField.PERMANENT_ADDRESS]: z.discriminatedUnion("mode", [
    z.strictObject(structuredAddress),
    z.strictObject(manualAddress),
  ]),
  [ProfileChangeField.VEHICLE_CLASSES]: z.array(objectId),
} satisfies { [Field in ProfileChangeField]: z.ZodType<FieldValueMap[Field]> };

export const profileFieldChangeSchema: Schema<IProfileFieldChangeModel> = new Schema<IProfileFieldChangeModel>({
  field: {
    type: String,
    required: true,
    enum: Object.values(ProfileChangeField),
    validate: {
      validator(this: unknown, field: ProfileChangeField): boolean {
        if (typeof this !== "object" || this === null || !("previousValue" in this) || !("proposedValue" in this)) {
          return false;
        }

        const valueSchema = valueSchemas[field];
        return valueSchema !== undefined &&
          valueSchema.safeParse(this.previousValue).success &&
          valueSchema.safeParse(this.proposedValue).success;
      },
      message: ErrorMessage.VALIDATION_FAILED,
    },
  },
  // Mixed preserves the distinct BSON types of the allowlisted values. The field validator
  // validates both values against the exact type selected by the discriminator.
  previousValue: Schema.Types.Mixed,
  proposedValue: Schema.Types.Mixed,
}, { _id: false, strict: "throw" });
