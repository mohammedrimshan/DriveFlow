import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { IOtpRateLimit } from "../entities/otp-rate-limit.entity.js";

type OtpRateLimitKey = Pick<IOtpRateLimit, "scopeType" | "scopeKey" | "limitType">;

type OtpRateLimitState = Pick<
  IOtpRateLimit,
  "eventTimestamps" | "cycleSendCount" | "nextAllowedAt" | "blockedUntil" | "purgeAt"
>;

export interface IOtpRateLimitRepository {
  findByScope(
    key: OtpRateLimitKey,
    context: ITransactionContext,
  ): Promise<IOtpRateLimit | null>;

  // Atomically create an absent bucket or update only if its enforcement state still matches.
  // A false result means the caller must re-evaluate the limits using fresh state.
  // Reserve all applicable buckets and create the challenge in the same transaction.
  compareAndSet(
    key: OtpRateLimitKey,
    expected: OtpRateLimitState | null,
    next: OtpRateLimitState,
    context: ITransactionContext,
  ): Promise<boolean>;
}
