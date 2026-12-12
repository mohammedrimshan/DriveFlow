import { Types, type HydratedDocument } from "mongoose";

import { ErrorMessage, ProfileChangeRequestType } from "../../../../shared/constants/enums/index.js";
import type { IContactReplacement, IProfileChangeRequest } from "../../domain/entities/profile-change-request.entity.js";
import type { IProfileChangeRequestModel } from "../models/profile-change-request.model.js";
import { toProfileFieldChange, toProfileFieldChangePersistence } from "./profile-field-change.mapper.js";
import {
  toNullableId,
  toNullableObjectId,
  toReviewEvent,
  toReviewEventPersistence,
} from "./student-embedded.mapper.js";

function copyContactReplacement(contact: IContactReplacement): IContactReplacement {
  return {
    previousValue: contact.previousValue,
    proposedValue: contact.proposedValue,
    baseSecurityVersion: contact.baseSecurityVersion,
  };
}

type RequestValues = Omit<IProfileChangeRequest, "requestType" | "changes" | "contactReplacement">;

function requestValues(request: Omit<RequestValues, "id" | "studentProfileId" | "requestedByUserId" |
  "assignedReviewerId" | "reviewedByUserId" | "reviewHistory">) {
  return {
    status: request.status,
    baseProfileRevision: request.baseProfileRevision,
    reason: request.reason,
    reviewStartedAt: request.reviewStartedAt,
    reviewedAt: request.reviewedAt,
    reviewReason: request.reviewReason,
    authorizedAt: request.authorizedAt,
    confirmationExpiresAt: request.confirmationExpiresAt,
    submittedAt: request.submittedAt,
    appliedAt: request.appliedAt,
    cancelledAt: request.cancelledAt,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
  };
}

export class ProfileChangeRequestMapper {
  static toEntity(document: HydratedDocument<IProfileChangeRequestModel>): IProfileChangeRequest {
    const base = {
      ...requestValues(document),
      id: document._id.toHexString(),
      studentProfileId: document.studentProfileId.toHexString(),
      requestedByUserId: document.requestedByUserId.toHexString(),
      assignedReviewerId: toNullableId(document.assignedReviewerId),
      reviewedByUserId: toNullableId(document.reviewedByUserId),
      reviewHistory: document.reviewHistory.map(toReviewEvent),
    };

    if (document.requestType === ProfileChangeRequestType.PROFILE_DETAILS) {
      if (document.contactReplacement !== null || document.changes.length === 0) {
        throw new Error(ErrorMessage.INVALID_REQUEST);
      }

      return {
        ...base,
        requestType: document.requestType,
        changes: document.changes.map(toProfileFieldChange),
        contactReplacement: null,
      };
    }

    if (document.contactReplacement === null || document.changes.length !== 0) {
      throw new Error(ErrorMessage.INVALID_REQUEST);
    }

    return {
      ...base,
      requestType: document.requestType,
      changes: [],
      contactReplacement: copyContactReplacement(document.contactReplacement),
    };
  }

  static toPersistence(entity: IProfileChangeRequest): IProfileChangeRequestModel & { _id: Types.ObjectId } {
    return {
      ...requestValues(entity),
      _id: new Types.ObjectId(entity.id),
      studentProfileId: new Types.ObjectId(entity.studentProfileId),
      requestedByUserId: new Types.ObjectId(entity.requestedByUserId),
      requestType: entity.requestType,
      changes: entity.changes.map(toProfileFieldChangePersistence),
      contactReplacement: entity.contactReplacement === null ? null : copyContactReplacement(entity.contactReplacement),
      assignedReviewerId: toNullableObjectId(entity.assignedReviewerId),
      reviewedByUserId: toNullableObjectId(entity.reviewedByUserId),
      reviewHistory: entity.reviewHistory.map(toReviewEventPersistence),
    };
  }
}
