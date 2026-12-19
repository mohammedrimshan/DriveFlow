import { Types } from "mongoose";

import { AddressMode, ErrorMessage } from "../../../../shared/constants/enums/index.js";
import type { IReviewEvent } from "../../domain/entities/review-event.entity.js";
import type {
  IStudentAddress,
  IStudentPresentAddress,
} from "../../domain/entities/student-address.entity.js";
import type { IStudentPersonalDetails } from "../../domain/entities/student-personal-details.entity.js";
import type {
  IRegistrationProgress,
  IStudentReviewInformation,
} from "../../domain/entities/student-profile.entity.js";
import type { IRegistrationHandoff } from "../../domain/entities/student-registration-draft.entity.js";
import type { IRegistrationHandoffModel } from "../schemas/registration-handoff.schema.js";
import {
  isManualAddress,
  isStructuredAddress,
  type IStudentAddressModel,
  type IStudentPresentAddressModel,
} from "../schemas/student-address.schema.js";
import type { IStudentPersonalDetailsModel } from "../schemas/student-personal-details.schema.js";
import type {
  IReviewEventModel,
  IStudentReviewInformationModel,
} from "../schemas/student-review.schema.js";

export function toNullableId(value: Types.ObjectId | null): string | null {
  return value === null ? null : value.toHexString();
}

export function toNullableObjectId(value: string | null): Types.ObjectId | null {
  return value === null ? null : new Types.ObjectId(value);
}

export function toStudentAddress(address: IStudentAddressModel): IStudentAddress {
  const base = {
    countryId: address.countryId.toHexString(),
    residenceType: address.residenceType,
    addressLine1: address.addressLine1,
    addressLine2: address.addressLine2,
    addressLine3: address.addressLine3,
    pincode: address.pincode,
  };
  if (isStructuredAddress(address)) {
    return {
      ...base,
      mode: address.mode,
      stateId: address.stateId.toHexString(),
      districtId: address.districtId.toHexString(),
      subDistrictId: address.subDistrictId.toHexString(),
      localityId: address.localityId.toHexString(),
    };
  }

  if (isManualAddress(address)) {
    return {
      ...base,
      mode: address.mode,
      stateName: address.stateName,
      districtName: address.districtName,
      subDistrictName: address.subDistrictName,
      localityName: address.localityName,
    };
  }

  throw new Error(ErrorMessage.INVALID_LOCATION_HIERARCHY);
}

export function toStudentAddressPersistence(address: IStudentAddress): IStudentAddressModel {
  const base = {
    countryId: new Types.ObjectId(address.countryId),
    residenceType: address.residenceType,
    addressLine1: address.addressLine1,
    addressLine2: address.addressLine2,
    addressLine3: address.addressLine3,
    pincode: address.pincode,
  };
  if (address.mode === AddressMode.MASTER_DATA) {
    return {
      ...base,
      mode: address.mode,
      stateId: new Types.ObjectId(address.stateId),
      districtId: new Types.ObjectId(address.districtId),
      subDistrictId: new Types.ObjectId(address.subDistrictId),
      localityId: new Types.ObjectId(address.localityId),
    };
  }

  return {
    ...base,
    mode: address.mode,
    stateName: address.stateName,
    districtName: address.districtName,
    subDistrictName: address.subDistrictName,
    localityName: address.localityName,
  };
}

export function toStudentPresentAddress(address: IStudentPresentAddressModel): IStudentPresentAddress {
  return {
    ...toStudentAddress(address),
    residenceDuration: {
      years: address.residenceDuration.years,
      months: address.residenceDuration.months,
    },
  };
}

export function toStudentPresentAddressPersistence(
  address: IStudentPresentAddress,
): IStudentPresentAddressModel {
  return {
    ...toStudentAddressPersistence(address),
    residenceDuration: {
      years: address.residenceDuration.years,
      months: address.residenceDuration.months,
    },
  };
}

function personalDetailValues(details: Omit<IStudentPersonalDetails, "countryOfBirthId" | "qualificationId">) {
  return {
    firstName: details.firstName,
    middleName: details.middleName,
    lastName: details.lastName,
    relationshipType: details.relationshipType,
    relatedPersonName: details.relatedPersonName,
    gender: details.gender,
    dateOfBirth: details.dateOfBirth,
    placeOfBirth: details.placeOfBirth,
    bloodGroup: details.bloodGroup,
    landlineNumber: details.landlineNumber,
    emergencyContactNumber: details.emergencyContactNumber,
    identificationMark1: details.identificationMark1,
    identificationMark2: details.identificationMark2,
  };
}

export function toStudentPersonalDetails(details: IStudentPersonalDetailsModel): IStudentPersonalDetails {
  return {
    ...personalDetailValues(details),
    countryOfBirthId: details.countryOfBirthId.toHexString(),
    qualificationId: details.qualificationId.toHexString(),
  };
}

export function toStudentPersonalDetailsPersistence(
  details: IStudentPersonalDetails,
): IStudentPersonalDetailsModel {
  return {
    ...personalDetailValues(details),
    countryOfBirthId: new Types.ObjectId(details.countryOfBirthId),
    qualificationId: new Types.ObjectId(details.qualificationId),
  };
}

export function copyRegistrationProgress(progress: IRegistrationProgress): IRegistrationProgress {
  return {
    personalDetailsCompleted: progress.personalDetailsCompleted,
    addressDetailsCompleted: progress.addressDetailsCompleted,
    vehicleClassesCompleted: progress.vehicleClassesCompleted,
  };
}

export function toReviewEvent(event: IReviewEventModel): IReviewEvent {
  return {
    id: event._id.toHexString(),
    action: event.action,
    actorUserId: toNullableId(event.actorUserId),
    reviewedRevision: event.reviewedRevision,
    reason: event.reason,
    previousReviewerId: toNullableId(event.previousReviewerId),
    newReviewerId: toNullableId(event.newReviewerId),
    occurredAt: event.occurredAt,
  };
}

export function toReviewEventPersistence(event: IReviewEvent): IReviewEventModel {
  return {
    _id: new Types.ObjectId(event.id),
    action: event.action,
    actorUserId: toNullableObjectId(event.actorUserId),
    reviewedRevision: event.reviewedRevision,
    reason: event.reason,
    previousReviewerId: toNullableObjectId(event.previousReviewerId),
    newReviewerId: toNullableObjectId(event.newReviewerId),
    occurredAt: event.occurredAt,
  };
}

export function toStudentReviewInformation(review: IStudentReviewInformationModel): IStudentReviewInformation {
  return {
    submittedAt: review.submittedAt,
    assignedReviewerId: toNullableId(review.assignedReviewerId),
    reviewStartedAt: review.reviewStartedAt,
    reviewedByUserId: toNullableId(review.reviewedByUserId),
    reviewedAt: review.reviewedAt,
    reviewedRevision: review.reviewedRevision,
    rejectionReason: review.rejectionReason,
    history: review.history.map(toReviewEvent),
  };
}

export function toStudentReviewInformationPersistence(
  review: IStudentReviewInformation,
): IStudentReviewInformationModel {
  return {
    submittedAt: review.submittedAt,
    assignedReviewerId: toNullableObjectId(review.assignedReviewerId),
    reviewStartedAt: review.reviewStartedAt,
    reviewedByUserId: toNullableObjectId(review.reviewedByUserId),
    reviewedAt: review.reviewedAt,
    reviewedRevision: review.reviewedRevision,
    rejectionReason: review.rejectionReason,
    history: review.history.map(toReviewEventPersistence),
  };
}

export function toRegistrationHandoff(handoff: IRegistrationHandoffModel): IRegistrationHandoff {
  if (typeof handoff.tokenHash !== "string") {
    throw new Error(ErrorMessage.INVALID_REQUEST);
  }

  return {
    tokenHash: handoff.tokenHash,
    issuedByUserId: handoff.issuedByUserId.toHexString(),
    issuedAt: handoff.issuedAt,
    expiresAt: handoff.expiresAt,
    consumedAt: handoff.consumedAt,
  };
}

export function toRegistrationHandoffPersistence(handoff: IRegistrationHandoff): IRegistrationHandoffModel {
  return {
    tokenHash: handoff.tokenHash,
    issuedByUserId: new Types.ObjectId(handoff.issuedByUserId),
    issuedAt: handoff.issuedAt,
    expiresAt: handoff.expiresAt,
    consumedAt: handoff.consumedAt,
  };
}
