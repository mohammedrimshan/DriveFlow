import { Types, type QueryFilter, type UpdateQuery } from "mongoose";

import { OTP_CONFIG } from "../../../../config/otp.config.js";
import { getMongoSession } from "../../../../infrastructure/database/mongodb/mongo-transaction-context.js";
import { OtpStatus } from "../../../../shared/constants/enums/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { IOtpChallenge } from "../../domain/entities/otp-challenge.entity.js";
import type {
  CreateOtpChallengeData,
  IOtpChallengeRepository,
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

export class OtpChallengeRepository implements IOtpChallengeRepository {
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
    const document = await OtpChallengeModel.findOne(filter).select("+otpHash +bindingDigest")
      .session(getMongoSession(context, OtpChallengeModel.db)).exec();
    return document === null ? null : OtpChallengeMapper.toEntity(document);
  }

  private async update(
    filter: QueryFilter<IOtpChallengeModel>, update: UpdateQuery<IOtpChallengeModel>,
    context?: ITransactionContext,
  ): Promise<IOtpChallenge | null> {
    const document = await OtpChallengeModel.findOneAndUpdate(filter, update, {
      returnDocument: "after", runValidators: true, session: getMongoSession(context, OtpChallengeModel.db),
    }).select("+otpHash +bindingDigest").exec();
    return document === null ? null : OtpChallengeMapper.toEntity(document);
  }
}
