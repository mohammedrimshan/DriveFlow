import { OTP_CONFIG } from "../../../../config/otp.config.js";
import { OtpRateLimitScope, OtpRateLimitType } from "../../../../shared/constants/enums/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { IOtpRateLimitRepository } from "../../domain/repositories/otp-rate-limit.repository.interface.js";
import type { IOtpSecurityService } from "../../domain/services/otp-security.service.interface.js";
import type { BoundOtpOperation } from "./otp-authorization.js";
import { otpConflict, otpRateLimited } from "./otp-errors.js";

type Key = Parameters<IOtpRateLimitRepository["findByScope"]>[0];
type State = Parameters<IOtpRateLimitRepository["compareAndSet"]>[2];

export class OtpRateLimits {
  constructor(private readonly buckets: IOtpRateLimitRepository, private readonly security: IOtpSecurityService) {}

  async reserveSend(operation: BoundOtpOperation, now: Date, context: ITransactionContext): Promise<void> {
    const key = {
      scopeType: OtpRateLimitScope.SUBJECT,
      scopeKey: this.security.hashRateLimitScope(
        OtpRateLimitScope.SUBJECT, JSON.stringify([operation.subjectType, operation.subjectId, operation.purpose]),
        operation.channel,
      ),
      limitType: OtpRateLimitType.SEND_CYCLE,
    };
    const current = await this.buckets.findByScope(key, context);
    if ((current?.blockedUntil && current.blockedUntil > now) ||
      (current?.nextAllowedAt && current.nextAllowedAt > now)) {
      throw otpRateLimited(false);
    }

    const cycleSendCount = (!current || current.blockedUntil || current.purgeAt <= now
      ? 0 : current.cycleSendCount) + 1;
    if (cycleSendCount > OTP_CONFIG.MAX_SENDS_PER_CYCLE) throw otpRateLimited(false);

    const nextAllowedAt = new Date(now.getTime() + OTP_CONFIG.RESEND_COOLDOWN_MS);
    const blockedUntil = cycleSendCount === OTP_CONFIG.MAX_SENDS_PER_CYCLE
      ? new Date(now.getTime() + OTP_CONFIG.RECOVERY_PERIOD_MS) : null;
    await this.save(key, current, {
      eventTimestamps: [], cycleSendCount, nextAllowedAt, blockedUntil,
      purgeAt: new Date((blockedUntil ?? nextAllowedAt).getTime() + OTP_CONFIG.METADATA_RETENTION_MS),
    }, context);

    const scopes = [
      this.key(OtpRateLimitScope.DESTINATION, operation.destination, OtpRateLimitType.HOURLY_SEND),
      this.key(OtpRateLimitScope.SUBJECT, JSON.stringify([operation.subjectType, operation.subjectId]), OtpRateLimitType.HOURLY_SEND),
      this.key(OtpRateLimitScope.IP_ADDRESS, operation.clientIp, OtpRateLimitType.HOURLY_SEND),
    ];
    for (const scope of scopes) {
      await this.recordSendWindow(scope, OTP_CONFIG.HOURLY_SEND_WINDOW_MS,
        OTP_CONFIG.MAX_HOURLY_SENDS_PER_DESTINATION, now, context);
      await this.recordSendWindow({ ...scope, limitType: OtpRateLimitType.DAILY_SEND },
        OTP_CONFIG.DAILY_SEND_WINDOW_MS, OTP_CONFIG.MAX_DAILY_SENDS_PER_DESTINATION, now, context);
    }
  }

  async checkVerification(operation: BoundOtpOperation, now: Date, context: ITransactionContext) {
    const scopes = [
      this.key(OtpRateLimitScope.DESTINATION, operation.destination, OtpRateLimitType.VERIFICATION_FAILURE),
      this.key(OtpRateLimitScope.SUBJECT, JSON.stringify([operation.subjectType, operation.subjectId]), OtpRateLimitType.VERIFICATION_FAILURE),
    ];
    const checked = [];
    for (const key of scopes) {
      const current = await this.buckets.findByScope(key, context);
      const events = this.window(current, now, OTP_CONFIG.AGGREGATE_INCORRECT_ATTEMPTS_WINDOW_MS);
      if (events.length >= OTP_CONFIG.MAX_AGGREGATE_INCORRECT_ATTEMPTS) throw otpRateLimited(true);
      checked.push({ key, current, events });
    }
    return checked;
  }

  async recordVerificationFailure(
    checked: Awaited<ReturnType<OtpRateLimits["checkVerification"]>>, now: Date, context: ITransactionContext,
  ): Promise<void> {
    for (const { key, current, events } of checked) {
      await this.save(key, current, this.eventState(events, now, OTP_CONFIG.AGGREGATE_INCORRECT_ATTEMPTS_WINDOW_MS), context);
    }
  }

  private key(scopeType: OtpRateLimitScope, identity: string, limitType: OtpRateLimitType): Key {
    return { scopeType, limitType, scopeKey: this.security.hashRateLimitScope(scopeType, identity) };
  }

  private async recordSendWindow(
    key: Key, windowMs: number, maximum: number, now: Date, context: ITransactionContext,
  ): Promise<void> {
    const current = await this.buckets.findByScope(key, context);
    const events = this.window(current, now, windowMs);
    if (events.length >= maximum) throw otpRateLimited(false);
    await this.save(key, current, this.eventState(events, now, windowMs), context);
  }

  private window(state: State | null, now: Date, windowMs: number): Date[] {
    return state?.eventTimestamps.filter((event) => event.getTime() > now.getTime() - windowMs) ?? [];
  }

  private eventState(events: readonly Date[], now: Date, windowMs: number): State {
    return {
      eventTimestamps: [...events, now], cycleSendCount: 0, nextAllowedAt: null, blockedUntil: null,
      purgeAt: new Date(now.getTime() + windowMs + OTP_CONFIG.METADATA_RETENTION_MS),
    };
  }

  private async save(key: Key, current: State | null, next: State, context: ITransactionContext): Promise<void> {
    if (!await this.buckets.compareAndSet(key, current, next, context)) throw otpConflict();
  }
}
