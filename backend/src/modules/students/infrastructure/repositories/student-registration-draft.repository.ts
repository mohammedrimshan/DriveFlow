import { Types, type QueryFilter, type UpdateQuery } from "mongoose";
import { z } from "zod";

import { getMongoSession, requireMongoTransactionSession } from "../../../../infrastructure/database/mongodb/mongo-transaction-context.js";
import { MOBILE_REGISTRATION_POLICY_VERSION, REGISTRATION_DRAFT_CONFIG } from "../../../../config/registration-draft.config.js";
import { ErrorMessage, OtpChannel, RegistrationDraftStatus, RegistrationSource } from "../../../../shared/constants/enums/index.js";
import { ValidationError } from "../../../../shared/errors/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import { normalizeIndianMobile } from "../../../../shared/validators/indian-mobile.validator.js";
import type { IStudentRegistrationDraft } from "../../domain/entities/student-registration-draft.entity.js";
import type {
  CreateStudentRegistrationDraftData,
  IStudentRegistrationDraftRepository,
  IMobileRegistrationDraftRepository, MobileDraftCondition, MobileDraftMutation,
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

export class StudentRegistrationDraftRepository implements IStudentRegistrationDraftRepository, IMobileRegistrationDraftRepository {
  async create(
    data: CreateStudentRegistrationDraftData, context?: ITransactionContext,
  ): Promise<IStudentRegistrationDraft> {
    if (data.policyVersion !== undefined) throw new ValidationError();
    const session = getMongoSession(context, StudentRegistrationDraftModel.db);
    const now = new Date();
    const document = new StudentRegistrationDraftModel(StudentRegistrationDraftMapper.toPersistence({
      ...data, id: new Types.ObjectId().toHexString(), createdAt: now, updatedAt: now,
      emailVerificationRevision: 0, phoneVerificationRevision: 0, verifiedContacts: null,
    }));
    return StudentRegistrationDraftMapper.toEntity(await document.save({ session }));
  }

  async createMobile(phone: string, expiresAt: Date, context: ITransactionContext): Promise<IStudentRegistrationDraft> {
    const session = requireMongoTransactionSession(context, StudentRegistrationDraftModel.db);
    const now = new Date();
    if (normalizeIndianMobile(phone) !== phone || expiresAt <= now || expiresAt.getTime() - now.getTime() > REGISTRATION_DRAFT_CONFIG.DRAFT_VALIDITY_MS) throw new ValidationError();
    const document = new StudentRegistrationDraftModel(StudentRegistrationDraftMapper.toPersistence({
      id: new Types.ObjectId().toHexString(), policyVersion: MOBILE_REGISTRATION_POLICY_VERSION, authorizationFence: 0,
      registrationSource: RegistrationSource.SELF, createdByUserId: null, status: RegistrationDraftStatus.IN_PROGRESS,
      proposedPhone: phone, proposedEmail: null, emailVerificationRevision: 0, phoneVerificationRevision: 0,
      verifiedContacts: null, verifiedMobile: null, selectedCourse: null, personalDetails: null, presentAddress: null, permanentAddress: null,
      selectedVehicleClassIds: [], handoffInformation: null, activatedUserId: null, activatedAt: null, revision: 1,
      expiresAt, purgeAt: expiresAt, createdAt: now, updatedAt: now,
    }));
    return StudentRegistrationDraftMapper.toEntity(await document.save({ session }));
  }

  async findMobileById(id: string, context?: ITransactionContext): Promise<IStudentRegistrationDraft | null> {
    const document = await StudentRegistrationDraftModel.findOne({ _id: new Types.ObjectId(id), policyVersion: MOBILE_REGISTRATION_POLICY_VERSION })
      .session(getMongoSession(context, StudentRegistrationDraftModel.db)).exec();
    return document ? StudentRegistrationDraftMapper.toEntity(document) : null;
  }

  private mobileFilter(condition: MobileDraftCondition): QueryFilter<IStudentRegistrationDraftModel> {
    if (!Number.isSafeInteger(condition.revision) || condition.revision < 1 || condition.revision >= Number.MAX_SAFE_INTEGER ||
      !Number.isSafeInteger(condition.phoneRevision) || condition.phoneRevision < 0 || condition.phoneRevision >= Number.MAX_SAFE_INTEGER) throw new ValidationError();
    return { _id: new Types.ObjectId(condition.id), policyVersion: MOBILE_REGISTRATION_POLICY_VERSION,
      registrationSource: RegistrationSource.SELF, status: RegistrationDraftStatus.IN_PROGRESS, activatedUserId: null,
      revision: condition.revision, phoneVerificationRevision: condition.phoneRevision, expiresAt: { $gt: condition.now } };
  }

  async fenceMobile(condition: MobileDraftCondition, context: ITransactionContext): Promise<boolean> {
    const session = requireMongoTransactionSession(context, StudentRegistrationDraftModel.db);
    const result = await StudentRegistrationDraftModel.updateOne({ ...this.mobileFilter(condition),
      authorizationFence: { $gte: 0, $lt: Number.MAX_SAFE_INTEGER } }, { $inc: { authorizationFence: 1 } }, { session, timestamps: false }).exec();
    return result.modifiedCount === 1;
  }

  async mutateMobile(condition: MobileDraftCondition, mutation: MobileDraftMutation, context: ITransactionContext): Promise<IStudentRegistrationDraft | null> {
    const session = requireMongoTransactionSession(context, StudentRegistrationDraftModel.db);
    const filter = this.mobileFilter(condition);
    let update: UpdateQuery<IStudentRegistrationDraftModel>;
    switch (mutation.action) {
      case "verify":
        if (mutation.grant.phoneRevision !== condition.phoneRevision || mutation.grant.expiresAt <= condition.now || mutation.grant.verifiedAt > condition.now) throw new ValidationError();
        filter.verifiedMobile = null;
        filter.proposedPhone = mutation.grant.phone;
        filter.expiresAt = { $gt: condition.now, $gte: mutation.grant.expiresAt };
        update = { $set: { verifiedMobile: { ...mutation.grant, sessionId: new Types.ObjectId(mutation.grant.sessionId) } } };
        break;
      case "restart":
        if (normalizeIndianMobile(mutation.phone) !== mutation.phone) throw new ValidationError();
        update = { $set: { proposedPhone: mutation.phone, proposedEmail: null, verifiedMobile: null, verifiedContacts: null,
          personalDetails: null, presentAddress: null, permanentAddress: null, selectedVehicleClassIds: [], selectedCourse: null, handoffInformation: null },
          $inc: { phoneVerificationRevision: 1 } };
        break;
      case "save":
        filter["verifiedMobile.expiresAt"] = { $gt: condition.now };
        update = { $set: toRegistrationStepPersistence(mutation.step) };
        break;
      case "select":
        filter["verifiedMobile.expiresAt"] = { $gt: condition.now };
        update = { $set: { selectedCourse: { id: new Types.ObjectId(mutation.course.id), version: mutation.course.version } } };
        break;
      case "finalize":
        filter["verifiedMobile.expiresAt"] = { $gt: condition.now };
        update = { $set: { ...this.activationUpdate({ ...condition, expectedRevision: condition.revision, expectedStatus: RegistrationDraftStatus.IN_PROGRESS }, mutation.userId, mutation.purgeAt).$set,
          verifiedMobile: null, selectedCourse: null } };
        break;
    }
    const document = await StudentRegistrationDraftModel.findOneAndUpdate(filter, { ...update, $inc: { ...update.$inc, revision: 1 } },
      { session, returnDocument: "after", runValidators: true }).exec();
    return document ? StudentRegistrationDraftMapper.toEntity(document) : null;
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
    const document = await StudentRegistrationDraftModel.findOne({ ...filter, policyVersion: { $exists: false } })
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
        policyVersion: { $exists: false },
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
