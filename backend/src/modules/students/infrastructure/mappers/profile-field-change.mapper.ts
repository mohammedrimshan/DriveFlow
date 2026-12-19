import { Types } from "mongoose";

import { ProfileChangeField } from "../../../../shared/constants/enums/index.js";
import type { IProfileFieldChange } from "../../domain/entities/profile-change-request.entity.js";
import type { IProfileFieldChangeModel } from "../schemas/profile-field-change.schema.js";
import {
  toStudentAddress,
  toStudentAddressPersistence,
  toStudentPresentAddress,
  toStudentPresentAddressPersistence,
} from "./student-embedded.mapper.js";

type ScalarProfileChange = Exclude<IProfileFieldChange, {
  field: ProfileChangeField.COUNTRY_OF_BIRTH | ProfileChangeField.VEHICLE_CLASSES |
    ProfileChangeField.PRESENT_ADDRESS | ProfileChangeField.PERMANENT_ADDRESS;
}>;

function copyScalarProfileChange(change: ScalarProfileChange): ScalarProfileChange {
  switch (change.field) {
    case ProfileChangeField.FIRST_NAME:
    case ProfileChangeField.RELATED_PERSON_NAME:
      return { field: change.field, previousValue: change.previousValue, proposedValue: change.proposedValue };
    case ProfileChangeField.MIDDLE_NAME:
    case ProfileChangeField.LAST_NAME:
    case ProfileChangeField.PLACE_OF_BIRTH:
    case ProfileChangeField.IDENTIFICATION_MARK_1:
    case ProfileChangeField.IDENTIFICATION_MARK_2:
      return { field: change.field, previousValue: change.previousValue, proposedValue: change.proposedValue };
    case ProfileChangeField.RELATIONSHIP_TYPE:
      return { field: change.field, previousValue: change.previousValue, proposedValue: change.proposedValue };
    case ProfileChangeField.GENDER:
      return { field: change.field, previousValue: change.previousValue, proposedValue: change.proposedValue };
    case ProfileChangeField.DATE_OF_BIRTH:
      return { field: change.field, previousValue: change.previousValue, proposedValue: change.proposedValue };
  }
}

export function toProfileFieldChange(change: IProfileFieldChangeModel): IProfileFieldChange {
  switch (change.field) {
    case ProfileChangeField.COUNTRY_OF_BIRTH:
      return {
        field: change.field,
        previousValue: change.previousValue.toHexString(),
        proposedValue: change.proposedValue.toHexString(),
      };
    case ProfileChangeField.VEHICLE_CLASSES:
      return {
        field: change.field,
        previousValue: change.previousValue.map((id) => id.toHexString()),
        proposedValue: change.proposedValue.map((id) => id.toHexString()),
      };
    case ProfileChangeField.PRESENT_ADDRESS:
      return {
        field: change.field,
        previousValue: toStudentPresentAddress(change.previousValue),
        proposedValue: toStudentPresentAddress(change.proposedValue),
      };
    case ProfileChangeField.PERMANENT_ADDRESS:
      return {
        field: change.field,
        previousValue: toStudentAddress(change.previousValue),
        proposedValue: toStudentAddress(change.proposedValue),
      };
    default:
      return copyScalarProfileChange(change);
  }
}

export function toProfileFieldChangePersistence(change: IProfileFieldChange): IProfileFieldChangeModel {
  switch (change.field) {
    case ProfileChangeField.COUNTRY_OF_BIRTH:
      return {
        field: change.field,
        previousValue: new Types.ObjectId(change.previousValue),
        proposedValue: new Types.ObjectId(change.proposedValue),
      };
    case ProfileChangeField.VEHICLE_CLASSES:
      return {
        field: change.field,
        previousValue: change.previousValue.map((id) => new Types.ObjectId(id)),
        proposedValue: change.proposedValue.map((id) => new Types.ObjectId(id)),
      };
    case ProfileChangeField.PRESENT_ADDRESS:
      return {
        field: change.field,
        previousValue: toStudentPresentAddressPersistence(change.previousValue),
        proposedValue: toStudentPresentAddressPersistence(change.proposedValue),
      };
    case ProfileChangeField.PERMANENT_ADDRESS:
      return {
        field: change.field,
        previousValue: toStudentAddressPersistence(change.previousValue),
        proposedValue: toStudentAddressPersistence(change.proposedValue),
      };
    default:
      return copyScalarProfileChange(change);
  }
}
