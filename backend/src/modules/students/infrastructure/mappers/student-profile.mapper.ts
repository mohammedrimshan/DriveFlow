import { Types, type HydratedDocument } from "mongoose";

import type { IStudentProfile } from "../../domain/entities/student-profile.entity.js";
import type { IStudentProfileModel } from "../models/student-profile.model.js";
import {
  copyRegistrationProgress,
  toNullableId,
  toNullableObjectId,
  toStudentAddress,
  toStudentAddressPersistence,
  toStudentPersonalDetails,
  toStudentPersonalDetailsPersistence,
  toStudentPresentAddress,
  toStudentPresentAddressPersistence,
  toStudentReviewInformation,
  toStudentReviewInformationPersistence,
} from "./student-embedded.mapper.js";

export class StudentProfileMapper {
  static toEntity(document: HydratedDocument<IStudentProfileModel>): IStudentProfile {
    return {
      id: document._id.toHexString(),
      userId: document.userId.toHexString(),
      registrationSource: document.registrationSource,
      registeredBy: toNullableId(document.registeredBy),
      personalDetails: document.personalDetails === null ? null : toStudentPersonalDetails(document.personalDetails),
      presentAddress: document.presentAddress === null ? null : toStudentPresentAddress(document.presentAddress),
      permanentAddress: document.permanentAddress === null ? null : toStudentAddress(document.permanentAddress),
      selectedVehicleClassIds: document.selectedVehicleClassIds.map((id) => id.toHexString()),
      registrationProgress: copyRegistrationProgress(document.registrationProgress),
      reviewInformation: document.reviewInformation === null ? null : toStudentReviewInformation(document.reviewInformation),
      revision: document.revision,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
    };
  }

  static toPersistence(entity: IStudentProfile): IStudentProfileModel & { _id: Types.ObjectId } {
    return {
      ...(entity.originatingDraftId === undefined ? {} : { originatingDraftId: new Types.ObjectId(entity.originatingDraftId) }),
      ...(entity.courseSnapshot === undefined ? {} : { courseSnapshot: { ...entity.courseSnapshot,
        courseId: new Types.ObjectId(entity.courseSnapshot.courseId), vehicleClasses: entity.courseSnapshot.vehicleClasses.map((reference) => ({ ...reference, id: new Types.ObjectId(reference.id) })) } }),
      ...(entity.payment === undefined ? {} : { payment: { ...entity.payment, confirmedByUserId: toNullableObjectId(entity.payment.confirmedByUserId) } }),
      _id: new Types.ObjectId(entity.id),
      userId: new Types.ObjectId(entity.userId),
      registrationSource: entity.registrationSource,
      registeredBy: toNullableObjectId(entity.registeredBy),
      personalDetails: entity.personalDetails === null ? null : toStudentPersonalDetailsPersistence(entity.personalDetails),
      presentAddress: entity.presentAddress === null ? null : toStudentPresentAddressPersistence(entity.presentAddress),
      permanentAddress: entity.permanentAddress === null ? null : toStudentAddressPersistence(entity.permanentAddress),
      selectedVehicleClassIds: entity.selectedVehicleClassIds.map((id) => new Types.ObjectId(id)),
      registrationProgress: copyRegistrationProgress(entity.registrationProgress),
      reviewInformation: entity.reviewInformation === null ? null : toStudentReviewInformationPersistence(entity.reviewInformation),
      revision: entity.revision,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    };
  }
}
