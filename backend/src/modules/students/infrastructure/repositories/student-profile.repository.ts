import { Types, type QueryFilter, type UpdateQuery } from "mongoose";

import { getMongoSession, requireMongoTransactionSession } from "../../../../infrastructure/database/mongodb/mongo-transaction-context.js";
import { StudentPaymentStatus } from "../../../../shared/constants/enums/index.js";
import { ValidationError } from "../../../../shared/errors/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { IReviewEvent } from "../../domain/entities/review-event.entity.js";
import type { IStudentProfile } from "../../domain/entities/student-profile.entity.js";
import type {
  CreateStudentProfileData,
  DirectStudentProfileChanges,
  IStudentProfileRepository,
  ReviewedStudentProfileData,
  StudentRegistrationStep,
} from "../../domain/repositories/student-profile.repository.interface.js";
import {
  toReviewEventPersistence,
  toStudentAddressPersistence,
  toStudentPersonalDetailsPersistence,
  toStudentPresentAddressPersistence,
  toStudentReviewInformationPersistence,
} from "../mappers/student-embedded.mapper.js";
import { StudentProfileMapper } from "../mappers/student-profile.mapper.js";
import { StudentProfileModel, type IStudentProfileModel } from "../models/student-profile.model.js";
import { toRegistrationStepPersistence } from "./student-registration-step.persistence.js";

const progressFields = {
  personalDetails: "registrationProgress.personalDetailsCompleted",
  addresses: "registrationProgress.addressDetailsCompleted",
  vehicleClasses: "registrationProgress.vehicleClassesCompleted",
} as const;

export class StudentProfileRepository implements IStudentProfileRepository {
  async create(data: CreateStudentProfileData, context?: ITransactionContext): Promise<IStudentProfile> {
    const session = getMongoSession(context, StudentProfileModel.db);
    if (data.originatingDraftId !== undefined || data.courseSnapshot !== undefined || data.payment !== undefined) {
      if (!context || !data.originatingDraftId || !data.courseSnapshot || data.payment?.status !== StudentPaymentStatus.PENDING ||
        data.payment.confirmedByUserId !== null || data.payment.confirmedAt !== null) throw new ValidationError();
      requireMongoTransactionSession(context, StudentProfileModel.db);
    }
    const now = new Date();
    const document = new StudentProfileModel(StudentProfileMapper.toPersistence({
      ...data, id: new Types.ObjectId().toHexString(), createdAt: now, updatedAt: now,
    }));
    return StudentProfileMapper.toEntity(await document.save({ session }));
  }

  findById(id: string, context?: ITransactionContext): Promise<IStudentProfile | null> {
    return this.find({ _id: new Types.ObjectId(id) }, context);
  }

  findByUserId(userId: string, context?: ITransactionContext): Promise<IStudentProfile | null> {
    return this.find({ userId: new Types.ObjectId(userId) }, context);
  }

  updateRegistrationStep(
    id: string, expectedRevision: number, step: StudentRegistrationStep, context: ITransactionContext,
  ): Promise<IStudentProfile | null> {
    return this.update(id, expectedRevision, {}, {
      $set: { ...toRegistrationStepPersistence(step), [progressFields[step.step]]: true },
    }, context);
  }

  updateDirectDetails(
    id: string, expectedRevision: number, changes: DirectStudentProfileChanges, context?: ITransactionContext,
  ): Promise<IStudentProfile | null> {
    const fields: Record<string, string | Types.ObjectId | null> = {};
    if (changes.qualificationId !== undefined) fields["personalDetails.qualificationId"] = new Types.ObjectId(changes.qualificationId);
    if (changes.bloodGroup !== undefined) fields["personalDetails.bloodGroup"] = changes.bloodGroup;
    if (changes.landlineNumber !== undefined) fields["personalDetails.landlineNumber"] = changes.landlineNumber;
    if (changes.emergencyContactNumber !== undefined) fields["personalDetails.emergencyContactNumber"] = changes.emergencyContactNumber;

    if (Object.keys(fields).length === 0) {
      getMongoSession(context, StudentProfileModel.db);
      return Promise.resolve(null);
    }

    return this.update(id, expectedRevision, { personalDetails: { $type: "object" } }, { $set: fields }, context);
  }

  applyReviewedChanges(
    id: string, expectedRevision: number, data: ReviewedStudentProfileData, context: ITransactionContext,
  ): Promise<IStudentProfile | null> {
    return this.update(id, expectedRevision, {}, {
      $set: {
        personalDetails: data.personalDetails === null ? null : toStudentPersonalDetailsPersistence(data.personalDetails),
        presentAddress: data.presentAddress === null ? null : toStudentPresentAddressPersistence(data.presentAddress),
        permanentAddress: data.permanentAddress === null ? null : toStudentAddressPersistence(data.permanentAddress),
        selectedVehicleClassIds: data.selectedVehicleClassIds.map((value) => new Types.ObjectId(value)),
      },
    }, context);
  }

  startReview(
    id: string, expectedRevision: number, reviewerId: string, event: IReviewEvent, context: ITransactionContext,
  ): Promise<IStudentProfile | null> {
    return this.update(id, expectedRevision, {
      "reviewInformation.submittedAt": { $type: "date" },
      "reviewInformation.assignedReviewerId": null,
      "reviewInformation.reviewStartedAt": null,
      "reviewInformation.reviewedAt": null,
    }, {
      $set: {
        "reviewInformation.assignedReviewerId": new Types.ObjectId(reviewerId),
        "reviewInformation.reviewStartedAt": event.occurredAt,
      },
      $push: { "reviewInformation.history": toReviewEventPersistence(event) },
    }, context);
  }

  reassignReviewer(
    id: string, expectedRevision: number, expectedReviewerId: string, reviewerId: string,
    event: IReviewEvent, context: ITransactionContext,
  ): Promise<IStudentProfile | null> {
    return this.update(id, expectedRevision, this.assignedReview(expectedReviewerId), {
      $set: { "reviewInformation.assignedReviewerId": new Types.ObjectId(reviewerId) },
      $push: { "reviewInformation.history": toReviewEventPersistence(event) },
    }, context);
  }

  recordReviewDecision(
    id: string, expectedRevision: number, reviewerId: string,
    decision: { approved: true } | { approved: false; rejectionReason: string },
    event: IReviewEvent, context: ITransactionContext,
  ): Promise<IStudentProfile | null> {
    return this.update(id, expectedRevision, this.assignedReview(reviewerId), {
      $set: {
        "reviewInformation.reviewedByUserId": new Types.ObjectId(reviewerId),
        "reviewInformation.reviewedAt": event.occurredAt,
        "reviewInformation.reviewedRevision": expectedRevision,
        "reviewInformation.rejectionReason": decision.approved ? null : decision.rejectionReason,
      },
      $push: { "reviewInformation.history": toReviewEventPersistence(event) },
    }, context);
  }

  async recordSubmission(
    id: string, expectedRevision: number, event: IReviewEvent, context: ITransactionContext,
  ): Promise<IStudentProfile | null> {
    const review = toStudentReviewInformationPersistence({
      submittedAt: event.occurredAt,
      assignedReviewerId: null,
      reviewStartedAt: null,
      reviewedByUserId: null,
      reviewedAt: null,
      reviewedRevision: null,
      rejectionReason: null,
      history: [event],
    });

    const initial = await this.update(id, expectedRevision, { reviewInformation: null }, {
      $set: { reviewInformation: review },
    }, context);

    return initial ?? await this.update(id, expectedRevision, {
      "reviewInformation.reviewedAt": { $type: "date" },
      "reviewInformation.rejectionReason": { $type: "string" },
    }, {
      $set: {
        "reviewInformation.submittedAt": review.submittedAt,
        "reviewInformation.assignedReviewerId": null,
        "reviewInformation.reviewStartedAt": null,
        "reviewInformation.reviewedByUserId": null,
        "reviewInformation.reviewedAt": null,
        "reviewInformation.reviewedRevision": null,
        "reviewInformation.rejectionReason": null,
      },
      $push: { "reviewInformation.history": toReviewEventPersistence(event) },
    }, context);
  }

  private assignedReview(reviewerId: string): QueryFilter<IStudentProfileModel> {
    return {
      "reviewInformation.assignedReviewerId": new Types.ObjectId(reviewerId),
      "reviewInformation.reviewStartedAt": { $type: "date" },
      "reviewInformation.reviewedAt": null,
    };
  }

  private async find(
    filter: QueryFilter<IStudentProfileModel>, context?: ITransactionContext,
  ): Promise<IStudentProfile | null> {
    const document = await StudentProfileModel.findOne(filter)
      .session(getMongoSession(context, StudentProfileModel.db)).exec();
    return document === null ? null : StudentProfileMapper.toEntity(document);
  }

  private async update(
    id: string, revision: number, condition: QueryFilter<IStudentProfileModel>,
    update: UpdateQuery<IStudentProfileModel>, context?: ITransactionContext,
  ): Promise<IStudentProfile | null> {
    const document = await StudentProfileModel.findOneAndUpdate(
      { ...condition, _id: new Types.ObjectId(id), revision },
      { ...update, $inc: { revision: 1 } },
      { returnDocument: "after", runValidators: true, session: getMongoSession(context, StudentProfileModel.db) },
    ).exec();
    return document === null ? null : StudentProfileMapper.toEntity(document);
  }
}
