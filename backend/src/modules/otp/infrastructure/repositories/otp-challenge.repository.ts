import { Types, type QueryFilter, type UpdateQuery } from "mongoose";

import { OTP_CONFIG, REVISED_OTP_VERSIONS } from "../../../../config/otp.config.js";
import { getMongoSession } from "../../../../infrastructure/database/mongodb/mongo-transaction-context.js";
import { ErrorMessage, OtpChannel, OtpStatus } from "../../../../shared/constants/enums/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import { normalizeIndianMobile } from "../../../../shared/validators/indian-mobile.validator.js";
import type { IOtpChallenge, IOtpIssueHistoryEntry, IPendingOtpDelivery, IRevisedOtpChallenge } from "../../domain/entities/otp-challenge.entity.js";
import type {
  CreateOtpChallengeData,
  IOtpChallengeRepository,
  IRevisedOtpChallengeRepository,
  RevisedOtpBinding,
  RevisedOtpCandidate,
  RevisedOtpCondition,
  RevisedOtpDeliveryCondition,
  RevisedOtpVerificationCondition,
} from "../../domain/repositories/otp-challenge.repository.interface.js";
import { OtpChallengeMapper } from "../mappers/otp-challenge.mapper.js";
import { OtpChallengeModel, type IOtpChallengeModel } from "../models/otp-challenge.model.js";

type Subject = Parameters<IOtpChallengeRepository["findLiveBySubjectPurposeAndChannel"]>[0];
type AcceptedDelivery = Parameters<IOtpChallengeRepository["recordDeliveryAccepted"]>[1];
type ActiveCondition = Parameters<IOtpChallengeRepository["markVerified"]>[0];
type AttemptLimit = Parameters<IOtpChallengeRepository["recordFailedAttempt"]>[1];
type VerifiedProof = Parameters<IOtpChallengeRepository["markVerified"]>[1];
type ProofCondition = Parameters<IOtpChallengeRepository["consumeProof"]>[0];
type InvalidateCondition = Parameters<IOtpChallengeRepository["invalidate"]>[0];
type ExpireCondition = Parameters<IOtpChallengeRepository["expire"]>[0];

const revisedProjection = "+otpHash +bindingDigest +pendingDelivery +issueHistory";
const digest = /^[a-f0-9]{64}$/;
const replaceableStatuses: readonly OtpStatus[] = [
  OtpStatus.ACTIVE, OtpStatus.EXPIRED, OtpStatus.LOCKED, OtpStatus.DELIVERY_FAILED, OtpStatus.DELIVERY_UNCERTAIN,
];

export class OtpChallengeRepository implements IOtpChallengeRepository, IRevisedOtpChallengeRepository {
  async create(data: CreateOtpChallengeData, context?: ITransactionContext): Promise<IOtpChallenge> {
    const session = getMongoSession(context, OtpChallengeModel.db);
    const now = new Date();
    const document = new OtpChallengeModel(OtpChallengeMapper.toPersistence({
      ...data,
      status: OtpStatus.PENDING_DELIVERY,
      failedAttempts: 0,
      deliveryInformation: null,
      verifiedAt: null,
      proofExpiresAt: null,
      consumedAt: null,
      createdAt: now,
      updatedAt: now,
    }));
    return OtpChallengeMapper.toEntity(await document.save({ session }));
  }

  findById(id: string, context?: ITransactionContext): Promise<IOtpChallenge | null> {
    return this.find({ _id: new Types.ObjectId(id) }, context);
  }

  findLiveBySubjectPurposeAndChannel(subject: Subject, context?: ITransactionContext): Promise<IOtpChallenge | null> {
    return this.find({
      subjectType: subject.subjectType,
      subjectId: new Types.ObjectId(subject.subjectId),
      purpose: subject.purpose,
      channel: subject.channel,
      // Expired rows can still occupy the partial unique index until the caller expires them.
      status: { $in: [OtpStatus.PENDING_DELIVERY, OtpStatus.ACTIVE, OtpStatus.VERIFIED] },
    }, context);
  }

  recordDeliveryAccepted(
    id: string, delivery: AcceptedDelivery, context?: ITransactionContext,
  ): Promise<IOtpChallenge | null> {
    if (delivery.expiresAt <= delivery.now) {
      getMongoSession(context, OtpChallengeModel.db);
      return Promise.resolve(null);
    }

    return this.update({
      _id: new Types.ObjectId(id),
      status: OtpStatus.PENDING_DELIVERY,
      deliveryExpiresAt: { $gt: delivery.now },
      otpHash: { $type: "string" },
    }, {
      $set: {
        status: OtpStatus.ACTIVE,
        expiresAt: delivery.expiresAt,
        deliveryInformation: {
          providerMessageId: delivery.providerMessageId,
          acceptedAt: delivery.acceptedAt,
          failedAt: null,
        },
      },
      $max: { purgeAt: new Date(delivery.expiresAt.getTime() + OTP_CONFIG.METADATA_RETENTION_MS) },
    }, context);
  }

  recordDeliveryFailed(
    id: string, failedAt: Date, purgeAt: Date, context?: ITransactionContext,
  ): Promise<IOtpChallenge | null> {
    return this.update({
      _id: new Types.ObjectId(id), status: OtpStatus.PENDING_DELIVERY,
    }, { $set: {
      status: OtpStatus.DELIVERY_FAILED,
      otpHash: null,
      purgeAt,
      deliveryInformation: { providerMessageId: null, acceptedAt: null, failedAt },
    } }, context);
  }

  recordFailedAttempt(
    condition: ActiveCondition, limit: AttemptLimit, context: ITransactionContext,
  ): Promise<IOtpChallenge | null> {
    const maximumAttempts = Math.min(limit.maximumAttempts, OTP_CONFIG.MAX_INCORRECT_ATTEMPTS_PER_CHALLENGE);
    const locksChallenge = condition.expectedFailedAttempts + 1 >= maximumAttempts;
    return this.update({
      ...this.activeChallenge(condition),
      failedAttempts: { $eq: condition.expectedFailedAttempts, $lt: maximumAttempts },
    }, {
      $inc: { failedAttempts: 1 },
      ...(locksChallenge ? {
        $set: { status: OtpStatus.LOCKED, otpHash: null, purgeAt: limit.lockedPurgeAt },
      } : {}),
    }, context);
  }

  markVerified(
    condition: ActiveCondition, proof: VerifiedProof, context: ITransactionContext,
  ): Promise<IOtpChallenge | null> {
    if (proof.expiresAt <= condition.now) {
      getMongoSession(context, OtpChallengeModel.db);
      return Promise.resolve(null);
    }

    return this.update({
      ...this.activeChallenge(condition),
      failedAttempts: { $eq: condition.expectedFailedAttempts, $lt: OTP_CONFIG.MAX_INCORRECT_ATTEMPTS_PER_CHALLENGE },
    }, { $set: {
      status: OtpStatus.VERIFIED,
      verifiedAt: condition.now,
      proofExpiresAt: proof.expiresAt,
      purgeAt: proof.purgeAt,
      otpHash: null,
    } }, context);
  }

  consumeProof(condition: ProofCondition, purgeAt: Date, context: ITransactionContext): Promise<IOtpChallenge | null> {
    return this.update({
      ...this.boundOperation(condition),
      status: OtpStatus.VERIFIED,
      proofExpiresAt: { $gt: condition.now },
      consumedAt: null,
    }, { $set: {
      status: OtpStatus.CONSUMED,
      consumedAt: condition.now,
      otpHash: null,
      purgeAt,
    } }, context);
  }

  invalidate(
    condition: InvalidateCondition, purgeAt: Date, context: ITransactionContext,
  ): Promise<IOtpChallenge | null> {
    return this.update({
      ...this.boundOperation(condition),
      status: condition.expectedStatus,
      consumedAt: null,
    }, { $set: { status: OtpStatus.INVALIDATED, otpHash: null, purgeAt } }, context);
  }

  expire(condition: ExpireCondition, purgeAt: Date, context: ITransactionContext): Promise<IOtpChallenge | null> {
    const deadline = {
      [OtpStatus.PENDING_DELIVERY]: "deliveryExpiresAt",
      [OtpStatus.ACTIVE]: "expiresAt",
      [OtpStatus.VERIFIED]: "proofExpiresAt",
    } as const;
    return this.update({
      ...this.boundOperation(condition),
      status: condition.expectedStatus,
      consumedAt: null,
      [deadline[condition.expectedStatus]]: { $type: "date", $lte: condition.now },
    }, { $set: { status: OtpStatus.EXPIRED, otpHash: null, purgeAt } }, context);
  }

  async findRevisedByBinding(binding: RevisedOtpBinding, context: ITransactionContext): Promise<IRevisedOtpChallenge | null> {
    return this.findRevised(this.revisedBinding(binding), context);
  }

  async reserveInitial(binding: RevisedOtpBinding, id: string, candidate: RevisedOtpCandidate, now: Date,
    context: ITransactionContext): Promise<IRevisedOtpChallenge> {
    const session = this.requireTransaction(context);
    this.revisedBinding(binding);
    const pending = this.prepareCandidate(candidate, 1, binding.authorizationExpiresAt, now);
    const challenge: IRevisedOtpChallenge = {
      ...binding, id, generation: 0, nextGeneration: 2, revision: 1,
      status: OtpStatus.PENDING_DELIVERY, otpHash: null, pendingDelivery: pending,
      issueHistory: [this.pendingHistory(pending)], failedAttempts: 0, deliveryInformation: null,
      deliveryExpiresAt: pending.deliveryExpiresAt, expiresAt: now,
      verifiedAt: null, proofExpiresAt: null, consumedAt: null,
      purgeAt: new Date(binding.authorizationExpiresAt.getTime() + OTP_CONFIG.METADATA_RETENTION_MS),
      createdAt: now, updatedAt: now,
    };
    const document = new OtpChallengeModel(OtpChallengeMapper.toRevisedPersistence(challenge));
    // Duplicate operation/live-index keys abort the enclosing rate-limit transaction.
    return OtpChallengeMapper.toRevisedEntity(await document.save({ session }));
  }

  async reserveReplacement(condition: RevisedOtpCondition, candidate: RevisedOtpCandidate,
    context: ITransactionContext): Promise<IRevisedOtpChallenge | null> {
    const current = await this.readRevisedCondition(condition, context);
    if (!current || !replaceableStatuses.includes(current.status) || current.pendingDelivery !== null ||
      current.issueHistory.length >= OTP_CONFIG.MAX_ISSUE_HISTORY_ENTRIES ||
      current.issueHistory.some((entry) => entry.requestIdDigest === candidate.requestIdDigest)) return null;

    const pending = this.prepareCandidate(candidate, current.nextGeneration, current.authorizationExpiresAt, condition.now);
    return this.writeRevised(condition, current, {
      // Keep the old active generation usable until the candidate is actually promoted.
      status: current.status === OtpStatus.ACTIVE ? OtpStatus.ACTIVE : OtpStatus.PENDING_DELIVERY,
      nextGeneration: current.nextGeneration + 1,
      pendingDelivery: pending,
      deliveryExpiresAt: pending.deliveryExpiresAt,
      issueHistory: [...current.issueHistory, this.pendingHistory(pending)],
    }, context);
  }

  async promoteCandidate(condition: RevisedOtpDeliveryCondition, providerMessageId: string | null,
    context: ITransactionContext): Promise<IRevisedOtpChallenge | null> {
    const current = await this.readRevisedCondition(condition, context);
    const pending = current && this.ownedCandidate(current, condition);
    if (!current || !pending || pending.deliveryExpiresAt <= condition.now) return null;

    // A concurrent incorrect attempt can advance revision. The caller may re-read the same
    // candidate and retry finalization, but must never create a new delivery to do so.
    return this.writeRevised(condition, current, {
      status: OtpStatus.ACTIVE, generation: pending.generation, otpHash: pending.otpHash,
      failedAttempts: 0, expiresAt: this.boundedDeadline(condition.now, OTP_CONFIG.VALIDITY_MS, current.authorizationExpiresAt),
      deliveryInformation: { providerMessageId, acceptedAt: condition.now, failedAt: null },
      verifiedAt: null, proofExpiresAt: null,
      pendingDelivery: null, issueHistory: this.finalizedHistory(current, "accepted"),
    }, context);
  }

  async settleCandidateFailure(condition: RevisedOtpDeliveryCondition, outcome: "failed" | "uncertain",
    context: ITransactionContext): Promise<IRevisedOtpChallenge | null> {
    const current = await this.readRevisedCondition(condition, context);
    if (!current || !this.ownedCandidate(current, condition)) return null;
    return this.writeRevised(condition, current, this.failedCandidate(current, condition.now, outcome), context);
  }

  async recordRevisedFailedAttempt(condition: RevisedOtpVerificationCondition,
    context: ITransactionContext): Promise<IRevisedOtpChallenge | null> {
    const current = await this.readRevisedCondition(condition, context);
    if (!current || !this.verifiable(current, condition)) return null;
    const failedAttempts = current.failedAttempts + 1;
    const locked = failedAttempts >= OTP_CONFIG.MAX_INCORRECT_ATTEMPTS_PER_CHALLENGE;
    return this.writeRevised(condition, current, {
      failedAttempts,
      ...(locked ? {
        status: OtpStatus.LOCKED, otpHash: null, pendingDelivery: null,
        issueHistory: this.finalizedHistory(current, "invalidated"),
      } : {}),
    }, context);
  }

  async markRevisedVerified(condition: RevisedOtpVerificationCondition,
    context: ITransactionContext): Promise<IRevisedOtpChallenge | null> {
    const current = await this.readRevisedCondition(condition, context);
    if (!current || !this.verifiable(current, condition)) return null;
    return this.writeRevised(condition, current, {
      status: OtpStatus.VERIFIED, otpHash: null, verifiedAt: condition.now,
      proofExpiresAt: this.boundedDeadline(condition.now, OTP_CONFIG.PROOF_VALIDITY_MS, current.authorizationExpiresAt),
      pendingDelivery: null, issueHistory: this.finalizedHistory(current, "invalidated"),
    }, context);
  }

  async consumeRevisedProof(condition: RevisedOtpCondition, context: ITransactionContext): Promise<IRevisedOtpChallenge | null> {
    const current = await this.readRevisedCondition(condition, context);
    if (!current || current.status !== OtpStatus.VERIFIED || !current.proofExpiresAt || current.proofExpiresAt <= condition.now) return null;
    return this.writeRevised(condition, current, {
      status: OtpStatus.CONSUMED, consumedAt: condition.now, otpHash: null, pendingDelivery: null,
      issueHistory: this.finalizedHistory(current, "invalidated"),
    }, context);
  }

  async invalidateRevised(condition: RevisedOtpCondition, context: ITransactionContext): Promise<IRevisedOtpChallenge | null> {
    const current = await this.readRevisedCondition(condition, context, true);
    if (!current) return null;
    return this.writeRevised(condition, current, this.invalidatedState(current), context, true);
  }

  async expireRevised(condition: RevisedOtpCondition, context: ITransactionContext): Promise<IRevisedOtpChallenge | null> {
    const current = await this.readRevisedCondition(condition, context, true);
    if (!current) return null;
    if (current.authorizationExpiresAt <= condition.now) {
      return this.writeRevised(condition, current, this.invalidatedState(current), context, true);
    }
    if (current.pendingDelivery) {
      // An expired current code cannot verify, but a still-pending replacement may become active.
      if (current.pendingDelivery.deliveryExpiresAt > condition.now) return null;
      return this.writeRevised(condition, current, this.failedCandidate(current, condition.now, "uncertain"), context);
    }
    const expired = (current.status === OtpStatus.ACTIVE && current.expiresAt <= condition.now) ||
      (current.status === OtpStatus.VERIFIED && current.proofExpiresAt !== null && current.proofExpiresAt <= condition.now);
    if (!expired) return null;
    return this.writeRevised(condition, current, { status: OtpStatus.EXPIRED, otpHash: null, proofExpiresAt: null }, context);
  }

  private requireTransaction(context: ITransactionContext) {
    const session = getMongoSession(context, OtpChallengeModel.db);
    if (!session) throw new Error(ErrorMessage.INVALID_REQUEST);
    return session;
  }

  private revisedBinding(binding: RevisedOtpBinding): QueryFilter<IOtpChallengeModel> {
    if (binding.policyVersion !== REVISED_OTP_VERSIONS.POLICY || binding.bindingVersion !== REVISED_OTP_VERSIONS.BINDING ||
      binding.channel !== OtpChannel.SMS || normalizeIndianMobile(binding.destination) !== binding.destination ||
      !digest.test(binding.bindingDigest) || !Number.isSafeInteger(binding.operationBindingRevision) ||
      binding.operationBindingRevision < 0 || !Number.isFinite(binding.authorizationExpiresAt.getTime())) {
      throw new Error(ErrorMessage.INVALID_REQUEST);
    }
    return {
      policyVersion: REVISED_OTP_VERSIONS.POLICY, bindingVersion: REVISED_OTP_VERSIONS.BINDING,
      purpose: binding.purpose, channel: binding.channel, destination: binding.destination,
      subjectType: binding.subjectType, subjectId: new Types.ObjectId(binding.subjectId), bindingDigest: binding.bindingDigest,
      operationBindingRevision: binding.operationBindingRevision, authorizationExpiresAt: binding.authorizationExpiresAt,
    };
  }

  private revisedCondition(condition: RevisedOtpCondition, allowExpired: boolean): QueryFilter<IOtpChallengeModel> {
    if (!Number.isSafeInteger(condition.expectedRevision) || condition.expectedRevision < 1 ||
      condition.expectedRevision >= Number.MAX_SAFE_INTEGER || !Number.isSafeInteger(condition.expectedGeneration) ||
      condition.expectedGeneration < 0 || !Number.isFinite(condition.now.getTime())) throw new Error(ErrorMessage.INVALID_REQUEST);
    return {
      ...this.revisedBinding(condition), _id: new Types.ObjectId(condition.id),
      revision: condition.expectedRevision, generation: condition.expectedGeneration,
      status: { $nin: [OtpStatus.CONSUMED, OtpStatus.INVALIDATED] }, consumedAt: null,
      ...(allowExpired ? {} : { authorizationExpiresAt: { $eq: condition.authorizationExpiresAt, $gt: condition.now } }),
    };
  }

  private async findRevised(filter: QueryFilter<IOtpChallengeModel>, context: ITransactionContext): Promise<IRevisedOtpChallenge | null> {
    const document = await OtpChallengeModel.findOne(filter).select(revisedProjection).session(this.requireTransaction(context)).exec();
    return document === null ? null : OtpChallengeMapper.toRevisedEntity(document);
  }

  private readRevisedCondition(condition: RevisedOtpCondition, context: ITransactionContext, allowExpired = false) {
    return this.findRevised(this.revisedCondition(condition, allowExpired), context);
  }

  private async writeRevised(condition: RevisedOtpCondition, current: IRevisedOtpChallenge,
    changes: Partial<Pick<IRevisedOtpChallenge, "status" | "generation" | "nextGeneration" | "otpHash" |
      "pendingDelivery" | "issueHistory" | "failedAttempts" | "expiresAt" | "deliveryExpiresAt" |
      "deliveryInformation" | "verifiedAt" | "proofExpiresAt" | "consumedAt">>,
    context: ITransactionContext, allowExpired = false): Promise<IRevisedOtpChallenge | null> {
    const filter = {
      ...this.revisedCondition(condition, allowExpired), status: current.status,
      ...(current.pendingDelivery ? {
        "pendingDelivery.generation": current.pendingDelivery.generation,
        "pendingDelivery.requestIdDigest": current.pendingDelivery.requestIdDigest,
        "pendingDelivery.dispatchOwnerDigest": current.pendingDelivery.dispatchOwnerDigest,
      } : { pendingDelivery: null }),
    };
    const document = await OtpChallengeModel.findOneAndUpdate(filter, {
      $set: changes, $inc: { revision: 1 },
    }, { returnDocument: "after", runValidators: true, session: this.requireTransaction(context) }).select(revisedProjection).exec();
    return document === null ? null : OtpChallengeMapper.toRevisedEntity(document);
  }

  private prepareCandidate(candidate: RevisedOtpCandidate, generation: number, authorizationExpiresAt: Date, now: Date): IPendingOtpDelivery {
    if (!Number.isFinite(now.getTime()) || authorizationExpiresAt <= now || candidate.generation !== generation ||
      !Number.isSafeInteger(generation) || generation < 1 || !digest.test(candidate.requestIdDigest) ||
      !digest.test(candidate.dispatchOwnerDigest) || !digest.test(candidate.otpHash)) throw new Error(ErrorMessage.INVALID_REQUEST);
    return {
      generation, requestIdDigest: candidate.requestIdDigest, dispatchOwnerDigest: candidate.dispatchOwnerDigest,
      otpHash: candidate.otpHash, reservedAt: now,
      deliveryExpiresAt: this.boundedDeadline(now, OTP_CONFIG.PENDING_DELIVERY_TIMEOUT_MS, authorizationExpiresAt),
    };
  }

  private boundedDeadline(now: Date, duration: number, authorizationExpiresAt: Date): Date {
    return new Date(Math.min(now.getTime() + duration, authorizationExpiresAt.getTime()));
  }

  private pendingHistory(candidate: IPendingOtpDelivery): IOtpIssueHistoryEntry {
    return { generation: candidate.generation, requestIdDigest: candidate.requestIdDigest, outcome: "pending", occurredAt: candidate.reservedAt };
  }

  private ownedCandidate(current: IRevisedOtpChallenge, condition: RevisedOtpDeliveryCondition): IPendingOtpDelivery | null {
    const pending = current.pendingDelivery;
    return pending && (current.status === OtpStatus.ACTIVE || current.status === OtpStatus.PENDING_DELIVERY) &&
      pending.generation === condition.candidateGeneration && pending.requestIdDigest === condition.requestIdDigest &&
      pending.dispatchOwnerDigest === condition.dispatchOwnerDigest ? pending : null;
  }

  private finalizedHistory(current: IRevisedOtpChallenge, outcome: Exclude<IOtpIssueHistoryEntry["outcome"], "pending">): readonly IOtpIssueHistoryEntry[] {
    return current.issueHistory.map((entry) => entry.outcome === "pending" ? { ...entry, outcome } : entry);
  }

  private failedCandidate(current: IRevisedOtpChallenge, now: Date, outcome: "failed" | "uncertain") {
    const previousActive = current.status === OtpStatus.ACTIVE && current.expiresAt > now;
    return {
      pendingDelivery: null, issueHistory: this.finalizedHistory(current, outcome),
      ...(previousActive ? {} : {
        status: current.status === OtpStatus.ACTIVE ? OtpStatus.EXPIRED :
          outcome === "failed" ? OtpStatus.DELIVERY_FAILED : OtpStatus.DELIVERY_UNCERTAIN,
        otpHash: null,
      }),
    };
  }

  private invalidatedState(current: IRevisedOtpChallenge) {
    return {
      status: OtpStatus.INVALIDATED, otpHash: null, proofExpiresAt: null, pendingDelivery: null,
      issueHistory: this.finalizedHistory(current, "invalidated"),
    };
  }

  private verifiable(current: IRevisedOtpChallenge, condition: RevisedOtpVerificationCondition): boolean {
    return current.status === OtpStatus.ACTIVE && current.expiresAt > condition.now &&
      current.otpHash !== null && current.otpHash === condition.expectedOtpHash &&
      current.failedAttempts === condition.expectedFailedAttempts && current.failedAttempts < OTP_CONFIG.MAX_INCORRECT_ATTEMPTS_PER_CHALLENGE;
  }

  private boundOperation(operation: Omit<ProofCondition, "now">): QueryFilter<IOtpChallengeModel> {
    return {
      _id: new Types.ObjectId(operation.id),
      purpose: operation.purpose,
      channel: operation.channel,
      destination: operation.destination,
      subjectType: operation.subjectType,
      subjectId: new Types.ObjectId(operation.subjectId),
      bindingDigest: operation.bindingDigest,
    };
  }

  private activeChallenge(condition: ActiveCondition): QueryFilter<IOtpChallengeModel> {
    return {
      ...this.boundOperation(condition),
      status: OtpStatus.ACTIVE,
      otpHash: condition.expectedOtpHash,
      expiresAt: { $gt: condition.now },
      consumedAt: null,
    };
  }

  private async find(
    filter: QueryFilter<IOtpChallengeModel>, context?: ITransactionContext,
  ): Promise<IOtpChallenge | null> {
    const document = await OtpChallengeModel.findOne({ ...filter, policyVersion: { $exists: false }, bindingVersion: { $exists: false } }).select("+otpHash +bindingDigest")
      .session(getMongoSession(context, OtpChallengeModel.db)).exec();
    return document === null ? null : OtpChallengeMapper.toEntity(document);
  }

  private async update(
    filter: QueryFilter<IOtpChallengeModel>, update: UpdateQuery<IOtpChallengeModel>,
    context?: ITransactionContext,
  ): Promise<IOtpChallenge | null> {
    const document = await OtpChallengeModel.findOneAndUpdate({ ...filter, policyVersion: { $exists: false }, bindingVersion: { $exists: false } }, update, {
      returnDocument: "after", runValidators: true, session: getMongoSession(context, OtpChallengeModel.db),
    }).select("+otpHash +bindingDigest").exec();
    return document === null ? null : OtpChallengeMapper.toEntity(document);
  }
}
