import { Types, type QueryFilter } from "mongoose";

import { getMongoSession } from "../../../../infrastructure/database/mongodb/mongo-transaction-context.js";
import {
  ProfileChangeRequestStatus,
  ProfileChangeRequestType,
  ReviewAction,
} from "../../../../shared/constants/enums/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { IProfileChangeRequest } from "../../domain/entities/profile-change-request.entity.js";
import type { IReviewEvent } from "../../domain/entities/review-event.entity.js";
import type {
  CreateProfileChangeRequestData,
  IProfileChangeRequestRepository,
} from "../../domain/repositories/profile-change-request.repository.interface.js";
import { ProfileChangeRequestMapper } from "../mappers/profile-change-request.mapper.js";
import { toNullableObjectId, toReviewEventPersistence } from "../mappers/student-embedded.mapper.js";
import {
  ProfileChangeRequestModel,
  type IProfileChangeRequestModel,
} from "../models/profile-change-request.model.js";

type TransitionCondition = Parameters<IProfileChangeRequestRepository["transition"]>[0];
type Transition = Parameters<IProfileChangeRequestRepository["transition"]>[1];

export class ProfileChangeRequestRepository implements IProfileChangeRequestRepository {
  async create(data: CreateProfileChangeRequestData, context?: ITransactionContext): Promise<IProfileChangeRequest> {
    const session = getMongoSession(context, ProfileChangeRequestModel.db);
    const now = new Date();
    const base = {
      id: new Types.ObjectId().toHexString(),
      studentProfileId: data.studentProfileId,
      requestedByUserId: data.requestedByUserId,
      baseProfileRevision: data.baseProfileRevision,
      reason: data.reason,
      status: ProfileChangeRequestStatus.PENDING,
      assignedReviewerId: null,
      reviewStartedAt: null,
      reviewedByUserId: null,
      reviewedAt: null,
      reviewReason: null,
      authorizedAt: null,
      confirmationExpiresAt: null,
      submittedAt: now,
      appliedAt: null,
      cancelledAt: null,
      createdAt: now,
      updatedAt: now,
      reviewHistory: [{
        id: new Types.ObjectId().toHexString(),
        action: ReviewAction.SUBMITTED,
        actorUserId: data.requestedByUserId,
        reviewedRevision: data.baseProfileRevision,
        reason: data.reason,
        previousReviewerId: null,
        newReviewerId: null,
        occurredAt: now,
      }],
    };
    const entity: IProfileChangeRequest = data.requestType === ProfileChangeRequestType.PROFILE_DETAILS
      ? { ...base, requestType: data.requestType, changes: data.changes, contactReplacement: null }
      : { ...base, requestType: data.requestType, changes: [], contactReplacement: data.contactReplacement };
    const document = new ProfileChangeRequestModel(ProfileChangeRequestMapper.toPersistence(entity));
    return ProfileChangeRequestMapper.toEntity(await document.save({ session }));
  }

  findById(id: string, context?: ITransactionContext): Promise<IProfileChangeRequest | null> {
    return this.find({ _id: new Types.ObjectId(id) }, context);
  }

  findByIdAndStudentProfileId(
    id: string, studentProfileId: string, context?: ITransactionContext,
  ): Promise<IProfileChangeRequest | null> {
    return this.find({ _id: new Types.ObjectId(id), studentProfileId: new Types.ObjectId(studentProfileId) }, context);
  }

  findActiveByStudentProfileId(
    studentProfileId: string, context?: ITransactionContext,
  ): Promise<IProfileChangeRequest | null> {
    return this.find({
      studentProfileId: new Types.ObjectId(studentProfileId),
      status: { $in: [
        ProfileChangeRequestStatus.PENDING,
        ProfileChangeRequestStatus.UNDER_REVIEW,
        ProfileChangeRequestStatus.AWAITING_CONFIRMATION,
      ] },
    }, context);
  }

  async transition(
    condition: TransitionCondition, transition: Transition, event: IReviewEvent, context: ITransactionContext,
  ): Promise<IProfileChangeRequest | null> {
    const session = getMongoSession(context, ProfileChangeRequestModel.db);
    const transitionWrite = this.transitionWrite(transition, condition.now);
    if (transitionWrite === null) return null;

    const document = await ProfileChangeRequestModel.findOneAndUpdate({
      _id: new Types.ObjectId(condition.id),
      baseProfileRevision: condition.expectedBaseProfileRevision,
      status: transition.expectedStatus,
      assignedReviewerId: toNullableObjectId(transition.expectedReviewerId),
      ...transitionWrite.filter,
    }, {
      $set: transitionWrite.fields,
      $push: { reviewHistory: toReviewEventPersistence(event) },
    }, { returnDocument: "after", runValidators: true, session }).exec();
    return document === null ? null : ProfileChangeRequestMapper.toEntity(document);
  }

  private transitionWrite(
    transition: Transition, now: Date,
  ): { filter: QueryFilter<IProfileChangeRequestModel>; fields: Partial<IProfileChangeRequestModel> } | null {
    switch (transition.action) {
      case "startReview":
        return {
          filter: { reviewStartedAt: null },
          fields: {
            status: ProfileChangeRequestStatus.UNDER_REVIEW,
            assignedReviewerId: new Types.ObjectId(transition.reviewerId),
            reviewStartedAt: now,
          },
        };
      case "cancel":
        return {
          filter: { requestedByUserId: new Types.ObjectId(transition.requestedByUserId) },
          fields: { status: ProfileChangeRequestStatus.CANCELLED, cancelledAt: now },
        };
      case "reassignReviewer":
        if (transition.reviewerId === transition.expectedReviewerId) return null;
        return {
          filter: {},
          fields: { assignedReviewerId: new Types.ObjectId(transition.reviewerId) },
        };
      case "approveProfileDetails":
        return {
          filter: { requestType: ProfileChangeRequestType.PROFILE_DETAILS },
          fields: {
            status: ProfileChangeRequestStatus.APPROVED,
            reviewedByUserId: new Types.ObjectId(transition.expectedReviewerId),
            reviewedAt: now,
            appliedAt: now,
          },
        };
      case "reject":
        return {
          filter: {},
          fields: {
            status: ProfileChangeRequestStatus.REJECTED,
            reviewedByUserId: new Types.ObjectId(transition.expectedReviewerId),
            reviewedAt: now,
            reviewReason: transition.reason,
          },
        };
      case "authorizeContact":
        if (transition.confirmationExpiresAt <= now) return null;
        return {
          filter: { requestType: ProfileChangeRequestType.PHONE_REPLACEMENT },
          fields: {
            status: ProfileChangeRequestStatus.AWAITING_CONFIRMATION,
            reviewedByUserId: new Types.ObjectId(transition.expectedReviewerId),
            reviewedAt: now,
            authorizedAt: now,
            confirmationExpiresAt: transition.confirmationExpiresAt,
          },
        };
      case "confirmContact":
        return {
          filter: {
            requestType: ProfileChangeRequestType.PHONE_REPLACEMENT,
            confirmationExpiresAt: { $gt: now },
            "contactReplacement.baseSecurityVersion": transition.expectedSecurityVersion,
          },
          fields: { status: ProfileChangeRequestStatus.APPROVED, appliedAt: now },
        };
      case "expireContact":
        return {
          filter: {
            confirmationExpiresAt: { $type: "date", $lte: now },
          },
          fields: { status: ProfileChangeRequestStatus.EXPIRED },
        };
    }
  }

  private async find(
    filter: QueryFilter<IProfileChangeRequestModel>, context?: ITransactionContext,
  ): Promise<IProfileChangeRequest | null> {
    const document = await ProfileChangeRequestModel.findOne(filter)
      .session(getMongoSession(context, ProfileChangeRequestModel.db)).exec();
    return document === null ? null : ProfileChangeRequestMapper.toEntity(document);
  }
}
