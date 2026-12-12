import { Types, type HydratedDocument } from "mongoose";

import type { IStudentRegistrationDraft } from "../../domain/entities/student-registration-draft.entity.js";
import type { IStudentRegistrationDraftModel } from "../models/student-registration-draft.model.js";
import {
  toNullableId,
  toNullableObjectId,
  toRegistrationHandoff,
  toRegistrationHandoffPersistence,
  toStudentAddress,
  toStudentAddressPersistence,
  toStudentPersonalDetails,
  toStudentPersonalDetailsPersistence,
  toStudentPresentAddress,
  toStudentPresentAddressPersistence,
} from "./student-embedded.mapper.js";

export class StudentRegistrationDraftMapper {
  // Full domain mapping requires explicit selection of the handoff hash when a handoff exists.
  static toEntity(document: HydratedDocument<IStudentRegistrationDraftModel>): IStudentRegistrationDraft {
    return {
      id: document._id.toHexString(),
      registrationSource: document.registrationSource,
      createdByUserId: toNullableId(document.createdByUserId),
      status: document.status,
      proposedEmail: document.proposedEmail,
      proposedPhone: document.proposedPhone,
      emailVerificationRevision: document.emailVerificationRevision,
      phoneVerificationRevision: document.phoneVerificationRevision,
      verifiedContacts: document.verifiedContacts === null ? null : {
        sessionId: document.verifiedContacts.sessionId.toHexString(),
        verifiedAt: document.verifiedContacts.verifiedAt,
        expiresAt: document.verifiedContacts.expiresAt,
      },
      personalDetails: document.personalDetails === null ? null : toStudentPersonalDetails(document.personalDetails),
      presentAddress: document.presentAddress === null ? null : toStudentPresentAddress(document.presentAddress),
      permanentAddress: document.permanentAddress === null ? null : toStudentAddress(document.permanentAddress),
      selectedVehicleClassIds: document.selectedVehicleClassIds.map((id) => id.toHexString()),
      handoffInformation: document.handoffInformation === null ? null : toRegistrationHandoff(document.handoffInformation),
      activatedUserId: toNullableId(document.activatedUserId),
      activatedAt: document.activatedAt,
      revision: document.revision,
      expiresAt: document.expiresAt,
      purgeAt: document.purgeAt,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
    };
  }

  static toPersistence(entity: IStudentRegistrationDraft): IStudentRegistrationDraftModel & { _id: Types.ObjectId } {
    return {
      _id: new Types.ObjectId(entity.id),
      registrationSource: entity.registrationSource,
      createdByUserId: toNullableObjectId(entity.createdByUserId),
      status: entity.status,
      proposedEmail: entity.proposedEmail,
      proposedPhone: entity.proposedPhone,
      emailVerificationRevision: entity.emailVerificationRevision,
      phoneVerificationRevision: entity.phoneVerificationRevision,
      verifiedContacts: entity.verifiedContacts === null ? null : {
        sessionId: new Types.ObjectId(entity.verifiedContacts.sessionId),
        verifiedAt: entity.verifiedContacts.verifiedAt,
        expiresAt: entity.verifiedContacts.expiresAt,
      },
      personalDetails: entity.personalDetails === null ? null : toStudentPersonalDetailsPersistence(entity.personalDetails),
      presentAddress: entity.presentAddress === null ? null : toStudentPresentAddressPersistence(entity.presentAddress),
      permanentAddress: entity.permanentAddress === null ? null : toStudentAddressPersistence(entity.permanentAddress),
      selectedVehicleClassIds: entity.selectedVehicleClassIds.map((id) => new Types.ObjectId(id)),
      handoffInformation: entity.handoffInformation === null ? null : toRegistrationHandoffPersistence(entity.handoffInformation),
      activatedUserId: toNullableObjectId(entity.activatedUserId),
      activatedAt: entity.activatedAt,
      revision: entity.revision,
      expiresAt: entity.expiresAt,
      purgeAt: entity.purgeAt,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    };
  }
}
