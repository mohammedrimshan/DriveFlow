import { Types, type QueryFilter, type UpdateQuery } from "mongoose";
import { z } from "zod";

import { getMongoSession } from "../../../../infrastructure/database/mongodb/mongo-transaction-context.js";
import { REGISTRATION_DRAFT_CONFIG } from "../../../../config/registration-draft.config.js";
import { ErrorMessage, OtpChannel, RegistrationDraftStatus, RegistrationSource } from "../../../../shared/constants/enums/index.js";
import { ValidationError } from "../../../../shared/errors/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import { normalizeIndianMobile } from "../../../../shared/validators/indian-mobile.validator.js";
import type { IStudentRegistrationDraft } from "../../domain/entities/student-registration-draft.entity.js";
import type {
  CreateStudentRegistrationDraftData,
  IStudentRegistrationDraftRepository,
} from "../../domain/repositories/student-registration-draft.repository.interface.js";
import type { StudentRegistrationStep } from "../../domain/repositories/student-profile.repository.interface.js";
import { toRegistrationHandoffPersistence } from "../mappers/student-embedded.mapper.js";
import { StudentRegistrationDraftMapper } from "../mappers/student-registration-draft.mapper.js";
import {
  StudentRegistrationDraftModel,
  type IStudentRegistrationDraftModel,
} from "../models/student-registration-draft.model.js";
import { toRegistrationStepPersistence } from "./student-registration-step.persistence.js";

type OpenDraftCondition = Parameters<IStudentRegistrationDraftRepository["updateRegistrationStep"]>[0];
type Handoff = Parameters<IStudentRegistrationDraftRepository["issueHandoff"]>[1];
type HandoffCondition = Parameters<IStudentRegistrationDraftRepository["consumeHandoff"]>[0];
type ContactBinding = Parameters<IStudentRegistrationDraftRepository["authorizeVerifiedContacts"]>[1];
type VerifiedDraftCondition = Parameters<IStudentRegistrationDraftRepository["activateVerifiedSelfRegistration"]>[0];
const canonicalEmail = z.string().trim().toLowerCase().pipe(z.email());

export class StudentRegistrationDraftRepository implements IStudentRegistrationDraftRepository {
  async create(
    data: CreateStudentRegistrationDraftData, context?: ITransactionContext,
  ): Promise<IStudentRegistrationDraft> {
    const session = getMongoSession(context, StudentRegistrationDraftModel.db);
    const now = new Date();
    const document = new StudentRegistrationDraftModel(StudentRegistrationDraftMapper.toPersistence({
      ...data, id: new Types.ObjectId().toHexString(), createdAt: now, updatedAt: now,
      emailVerificationRevision: 0, phoneVerificationRevision: 0, verifiedContacts: null,
    }));
    return StudentRegistrationDraftMapper.toEntity(await document.save({ session }));
  }

  findById(id: string, context?: ITransactionContext): Promise<IStudentRegistrationDraft | null> {
    return this.find({ _id: new Types.ObjectId(id) }, context);
  }

  findByIdAndCreator(
    id: string, createdByUserId: string, context?: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null> {
    return this.find({ _id: new Types.ObjectId(id), createdByUserId: new Types.ObjectId(createdByUserId) }, context);
  }

  findByHandoffHash(tokenHash: string, context?: ITransactionContext): Promise<IStudentRegistrationDraft | null> {
    const now = new Date();
    return this.find({
      registrationSource: RegistrationSource.STAFF_ASSISTED,
      status: RegistrationDraftStatus.AWAITING_STUDENT,
      expiresAt: { $gt: now },
      "handoffInformation.tokenHash": tokenHash,
      "handoffInformation.consumedAt": null,
      "handoffInformation.expiresAt": { $gt: now },
    }, context);
  }

  updateRegistrationStep(
    condition: OpenDraftCondition, step: StudentRegistrationStep, context?: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null> {
    const filter: QueryFilter<IStudentRegistrationDraftModel> = condition.registrationSessionId === undefined
      ? { registrationSource: RegistrationSource.STAFF_ASSISTED }
      : this.verifiedSelfRegistration(condition.registrationSessionId, condition.now);
    return this.update(condition, filter, { $set: toRegistrationStepPersistence(step) }, context);
  }

  updateProposedPhone(
    condition: OpenDraftCondition, proposedPhone: string, context?: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null> {
    return this.update(condition, { registrationSource: RegistrationSource.STAFF_ASSISTED }, {
      $set: { proposedPhone },
    }, context);
  }

  updateProposedContact(
    condition: OpenDraftCondition, channel: OtpChannel, normalizedDestination: string, context: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null> {
    this.requireTransaction(context);
    const normalized = channel === OtpChannel.EMAIL
      ? canonicalEmail.safeParse(normalizedDestination).data
      : normalizeIndianMobile(normalizedDestination);
    if (normalized == null || normalized !== normalizedDestination) {
      throw new ValidationError(ErrorMessage.INVALID_REQUEST);
    }

    const [field, verificationRevision] = channel === OtpChannel.EMAIL
      ? ["proposedEmail", "emailVerificationRevision"] as const
      : ["proposedPhone", "phoneVerificationRevision"] as const;
    return this.update(condition, {
      registrationSource: RegistrationSource.SELF,
      [field]: { $ne: normalizedDestination },
    }, {
      $set: { [field]: normalizedDestination, verifiedContacts: null },
      $inc: { [verificationRevision]: 1 },
    }, context);
  }

  authorizeVerifiedContacts(
    condition: OpenDraftCondition, binding: ContactBinding, sessionId: string, expiresAt: Date, context: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null> {
    this.requireTransaction(context);
    const lifetime = expiresAt.getTime() - condition.now.getTime();
    if (lifetime <= 0 || lifetime > REGISTRATION_DRAFT_CONFIG.DRAFT_SESSION_VALIDITY_MS) {
      return Promise.resolve(null);
    }

    return this.update(condition, {
      ...this.contactBinding(binding),
      registrationSource: RegistrationSource.SELF,
      verifiedContacts: null,
      expiresAt: { $gt: condition.now, $gte: expiresAt },
    }, {
      $set: { verifiedContacts: {
        sessionId: new Types.ObjectId(sessionId), verifiedAt: condition.now, expiresAt,
      } },
    }, context);
  }

  activateVerifiedSelfRegistration(
    condition: VerifiedDraftCondition, binding: ContactBinding, userId: string, purgeAt: Date, context: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null> {
    this.requireTransaction(context);
    return this.update(condition, {
      ...this.verifiedSelfRegistration(condition.registrationSessionId, condition.now),
      ...this.contactBinding(binding),
      personalDetails: { $type: "object" },
      presentAddress: { $type: "object" },
      permanentAddress: { $type: "object" },
      "selectedVehicleClassIds.0": { $exists: true },
    }, this.activationUpdate(condition, userId, purgeAt), context);
  }

  issueHandoff(
    condition: OpenDraftCondition, handoff: Handoff, context?: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null> {
    if (handoff.expiresAt <= condition.now) {
      getMongoSession(context, StudentRegistrationDraftModel.db);
      return Promise.resolve(null);
    }

    return this.update(condition, {
      registrationSource: RegistrationSource.STAFF_ASSISTED,
      "handoffInformation.consumedAt": null,
      expiresAt: { $gt: condition.now, $gte: handoff.expiresAt },
    }, {
      $set: {
        status: RegistrationDraftStatus.AWAITING_STUDENT,
        handoffInformation: toRegistrationHandoffPersistence({ ...handoff, consumedAt: null }),
      },
    }, context);
  }

  consumeHandoff(
    condition: HandoffCondition, tokenHash: string, context: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null> {
    return this.update(condition, {
      registrationSource: RegistrationSource.STAFF_ASSISTED,
      "handoffInformation.tokenHash": tokenHash,
      "handoffInformation.consumedAt": null,
      "handoffInformation.expiresAt": { $gt: condition.now },
    }, { $set: { "handoffInformation.consumedAt": condition.now } }, context);
  }

  activate(
    condition: OpenDraftCondition, userId: string, purgeAt: Date, context: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null> {
    return this.update(condition, { registrationSource: RegistrationSource.STAFF_ASSISTED },
      this.activationUpdate(condition, userId, purgeAt), context);
  }

  private activationUpdate(
    condition: OpenDraftCondition, userId: string, purgeAt: Date,
  ): UpdateQuery<IStudentRegistrationDraftModel> {
    return {
      $set: {
        status: RegistrationDraftStatus.ACTIVATED,
        activatedUserId: new Types.ObjectId(userId),
        activatedAt: condition.now,
        purgeAt,
        proposedEmail: null,
        proposedPhone: null,
        verifiedContacts: null,
        personalDetails: null,
        presentAddress: null,
        permanentAddress: null,
        selectedVehicleClassIds: [],
        handoffInformation: null,
      },
    };
  }

  cancel(condition: OpenDraftCondition, context: ITransactionContext): Promise<IStudentRegistrationDraft | null> {
    return this.update(condition, {}, {
      $set: { status: RegistrationDraftStatus.CANCELLED, handoffInformation: null, verifiedContacts: null },
    }, context);
  }

  private contactBinding(binding: ContactBinding): QueryFilter<IStudentRegistrationDraftModel> {
    return {
      proposedEmail: binding.email,
      proposedPhone: binding.phone,
      emailVerificationRevision: binding.emailVerificationRevision,
      phoneVerificationRevision: binding.phoneVerificationRevision,
    };
  }

  private requireTransaction(context: ITransactionContext): void {
    if (getMongoSession(context, StudentRegistrationDraftModel.db) === null) {
      throw new ValidationError(ErrorMessage.INVALID_REQUEST);
    }
  }

  private verifiedSelfRegistration(sessionId: string, now: Date): QueryFilter<IStudentRegistrationDraftModel> {
    return {
      registrationSource: RegistrationSource.SELF,
      "verifiedContacts.sessionId": new Types.ObjectId(sessionId),
      "verifiedContacts.expiresAt": { $gt: now },
    };
  }

  private async find(
    filter: QueryFilter<IStudentRegistrationDraftModel>, context?: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null> {
    const document = await StudentRegistrationDraftModel.findOne(filter)
      .select("+handoffInformation.tokenHash")
      .session(getMongoSession(context, StudentRegistrationDraftModel.db)).exec();
    return document === null ? null : StudentRegistrationDraftMapper.toEntity(document);
  }

  private async update(
    condition: OpenDraftCondition, additionalFilter: QueryFilter<IStudentRegistrationDraftModel>,
    update: UpdateQuery<IStudentRegistrationDraftModel>, context?: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null> {
    const document = await StudentRegistrationDraftModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(condition.id),
        revision: condition.expectedRevision,
        expiresAt: { $gt: condition.now },
        ...additionalFilter,
        status: {
          $eq: condition.expectedStatus,
          $in: [RegistrationDraftStatus.IN_PROGRESS, RegistrationDraftStatus.AWAITING_STUDENT],
        },
      },
      { ...update, $inc: { ...update.$inc, revision: 1 } },
      { returnDocument: "after", runValidators: true, session: getMongoSession(context, StudentRegistrationDraftModel.db) },
    ).select("+handoffInformation.tokenHash").exec();
    return document === null ? null : StudentRegistrationDraftMapper.toEntity(document);
  }
}
