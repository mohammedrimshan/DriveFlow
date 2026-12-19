import { mongo, Types } from "mongoose";

import { OTP_CONFIG } from "../../../../config/otp.config.js";
import { MongoTransactionContext } from "../../../../infrastructure/database/mongodb/mongo-transaction-context.js";
import { ErrorMessage, OtpRateLimitType } from "../../../../shared/constants/enums/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { IOtpRateLimit } from "../../domain/entities/otp-rate-limit.entity.js";
import type { IOtpRateLimitRepository } from "../../domain/repositories/otp-rate-limit.repository.interface.js";
import { OtpRateLimitMapper } from "../mappers/otp-rate-limit.mapper.js";
import { OtpRateLimitModel } from "../models/otp-rate-limit.model.js";

type RateLimitKey = Parameters<IOtpRateLimitRepository["compareAndSet"]>[0];
type RateLimitState = Parameters<IOtpRateLimitRepository["compareAndSet"]>[2];

const bucketLimits = {
  [OtpRateLimitType.SEND_CYCLE]: { count: OTP_CONFIG.MAX_SENDS_PER_CYCLE, windowMs: OTP_CONFIG.RECOVERY_PERIOD_MS },
  [OtpRateLimitType.HOURLY_SEND]: { count: OTP_CONFIG.MAX_HOURLY_SENDS_PER_DESTINATION, windowMs: OTP_CONFIG.HOURLY_SEND_WINDOW_MS },
  [OtpRateLimitType.DAILY_SEND]: { count: OTP_CONFIG.MAX_DAILY_SENDS_PER_DESTINATION, windowMs: OTP_CONFIG.DAILY_SEND_WINDOW_MS },
  [OtpRateLimitType.VERIFICATION_FAILURE]: {
    count: OTP_CONFIG.MAX_AGGREGATE_INCORRECT_ATTEMPTS, windowMs: OTP_CONFIG.AGGREGATE_INCORRECT_ATTEMPTS_WINDOW_MS,
  },
} as const;

export class OtpRateLimitRepository implements IOtpRateLimitRepository {
  async findByScope(key: RateLimitKey, context: ITransactionContext): Promise<IOtpRateLimit | null> {
    const session = this.requireTransaction(context);
    const document = await OtpRateLimitModel.findOne(this.bucketKey(key)).select("+scopeKey")
      .session(session).exec();
    return document === null ? null : OtpRateLimitMapper.toEntity(document);
  }

  async compareAndSet(
    key: RateLimitKey, expected: RateLimitState | null, next: RateLimitState, context: ITransactionContext,
  ): Promise<boolean> {
    const session = this.requireTransaction(context);
    const filter = this.bucketKey(key);
    const policy = bucketLimits[key.limitType];
    if (next.eventTimestamps.length > policy.count ||
      !Number.isInteger(next.cycleSendCount) || next.cycleSendCount < 0 ||
      next.cycleSendCount > OTP_CONFIG.MAX_SENDS_PER_CYCLE) {
      throw new Error(ErrorMessage.INVALID_REQUEST);
    }
    const state = {
      eventTimestamps: [...next.eventTimestamps],
      cycleSendCount: next.cycleSendCount,
      nextAllowedAt: next.nextAllowedAt,
      blockedUntil: next.blockedUntil,
      purgeAt: new Date(Math.max(
        next.purgeAt.getTime(),
        expected?.purgeAt.getTime() ?? 0,
        next.nextAllowedAt?.getTime() ?? 0,
        next.blockedUntil?.getTime() ?? 0,
        ...next.eventTimestamps.map((event) => event.getTime() + policy.windowMs),
      )),
    };

    if (expected === null) {
      const now = new Date();
      const document = new OtpRateLimitModel(OtpRateLimitMapper.toPersistence({
        ...filter, ...state, id: new Types.ObjectId().toHexString(), createdAt: now, updatedAt: now,
      }));
      // Let a duplicate-key race abort the transaction. Only a fresh transaction may re-evaluate it.
      await document.save({ session });
      return true;
    }

    const result = await OtpRateLimitModel.updateOne({
      ...filter,
      eventTimestamps: { $eq: [...expected.eventTimestamps] },
      cycleSendCount: expected.cycleSendCount,
      nextAllowedAt: expected.nextAllowedAt,
      blockedUntil: expected.blockedUntil,
      purgeAt: expected.purgeAt,
    }, { $set: state }, { runValidators: true }).session(session).exec();
    return result.matchedCount === 1;
  }

  private bucketKey(key: RateLimitKey): RateLimitKey {
    return { scopeType: key.scopeType, scopeKey: key.scopeKey, limitType: key.limitType };
  }

  private requireTransaction(context: ITransactionContext): mongo.ClientSession {
    try {
      if (!(context instanceof MongoTransactionContext)) throw new Error(ErrorMessage.INVALID_REQUEST);
      // Use the actual context method so a forged override cannot bypass its private scope checks.
      const session = MongoTransactionContext.prototype.getSession.call(context, OtpRateLimitModel.db);
      // The installed driver also checks client identity before executing operations.
      if (!(session instanceof mongo.ClientSession) || session.hasEnded || !session.inTransaction() ||
        !("client" in session) || session.client !== OtpRateLimitModel.db.getClient()) {
        throw new Error(ErrorMessage.INVALID_REQUEST);
      }
      return session;
    } catch {
      throw new Error(ErrorMessage.INVALID_REQUEST);
    }
  }
}
