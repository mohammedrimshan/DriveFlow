import { randomBytes } from "node:crypto";

import { OTP_CONFIG } from "../../../../config/otp.config.js";
import { OtpChannel, OtpStatus } from "../../../../shared/constants/enums/index.js";
import type { ITransactionManager } from "../../../../shared/interfaces/transaction-manager.interface.js";
import type { IOtpChallenge } from "../../domain/entities/otp-challenge.entity.js";
import type { IOtpChallengeRepository } from "../../domain/repositories/otp-challenge.repository.interface.js";
import type { IEmailOtpService } from "../../domain/services/email-otp.service.interface.js";
import type { IOtpSecurityService } from "../../domain/services/otp-security.service.interface.js";
import type { ISmsDeliveryResult, ISmsService } from "../../domain/services/sms.service.interface.js";
import type { IOtpDeliveryDTO } from "../dto/otp.dto.js";
import { isOtpId, matchesOtpOperation, resolveOtpOperation, type ResolveOtpAuthorization } from "./otp-authorization.js";
import { invalidOtp, otpConflict, runOtpTransaction } from "./otp-errors.js";
import type { OtpRateLimits } from "./otp-rate-limits.js";

const failedDelivery: ISmsDeliveryResult = { accepted: false, providerMessageId: null };

export class OtpIssuer {
  constructor(
    private readonly challenges: IOtpChallengeRepository,
    private readonly limits: OtpRateLimits,
    private readonly security: IOtpSecurityService,
    private readonly transactions: ITransactionManager,
    private readonly sms: ISmsService,
    private readonly email: IEmailOtpService,
  ) {}

  issue(authorization: ResolveOtpAuthorization, resendOf?: string): Promise<IOtpDeliveryDTO> {
    return this.issueCode(authorization, this.security.generateOtp(), resendOf);
  }

  async issueRegistrationPair(email: ResolveOtpAuthorization, sms: ResolveOtpAuthorization) {
    const { emailOtp, smsOtp } = this.security.generateRegistrationOtps();
    const issue = async (authorization: ResolveOtpAuthorization, channel: OtpChannel, code: string) => {
      try {
        return await this.issueCode(async (context) => {
          const operation = await authorization(context);
          return operation?.channel === channel ? operation : null;
        }, code, undefined, true);
      } catch {
        return { channel, delivery: "failed" as const };
      }
    };
    return {
      email: await issue(email, OtpChannel.EMAIL, emailOtp),
      sms: await issue(sms, OtpChannel.SMS, smsOtp),
    };
  }

  private async issueCode(
    authorization: ResolveOtpAuthorization, otp: string, resendOf?: string, reuseLive = false,
  ): Promise<IOtpDeliveryDTO> {
    if (resendOf !== undefined && !isOtpId(resendOf)) throw invalidOtp();

    // The ID must exist before hashing so that the stored digest binds the exact challenge.
    const id = randomBytes(12).toString("hex");
    const issuance = await runOtpTransaction(this.transactions, async (context) => {
      const previous = resendOf === undefined ? null : await this.challenges.findById(resendOf, context);
      if (resendOf !== undefined && !previous) throw invalidOtp();
      const operation = await resolveOtpOperation(
        (transaction) => authorization(transaction, previous?.channel), this.security, context,
      );
      if (previous && !matchesOtpOperation(previous, operation)) throw invalidOtp();
      const live = await this.challenges.findLiveBySubjectPurposeAndChannel(operation, context);
      if (previous && live && live.id !== previous.id) throw otpConflict();

      const now = new Date();
      if (reuseLive && live && matchesOtpOperation(live, operation) &&
        ((live.status === OtpStatus.ACTIVE && live.expiresAt > now) ||
          (live.status === OtpStatus.VERIFIED && live.proofExpiresAt !== null && live.proofExpiresAt > now))) {
        return { challenge: live, dispatch: false };
      }
      if (live?.status === OtpStatus.VERIFIED && matchesOtpOperation(live, operation) &&
        live.proofExpiresAt !== null && live.proofExpiresAt > now) {
        throw otpConflict();
      }

      await this.limits.reserveSend(operation, now, context);
      if (live && (live.status === OtpStatus.ACTIVE || live.status === OtpStatus.PENDING_DELIVERY ||
        live.status === OtpStatus.VERIFIED)) {
        const invalidated = await this.challenges.invalidate(
          { ...live, expectedStatus: live.status },
          new Date(now.getTime() + OTP_CONFIG.METADATA_RETENTION_MS),
          context,
        );
        if (!invalidated) throw otpConflict();
      }

      const deliveryExpiresAt = new Date(now.getTime() + OTP_CONFIG.PENDING_DELIVERY_TIMEOUT_MS);
      const { clientIp: _clientIp, ...binding } = operation;
      const challenge = await this.challenges.create({
        ...binding,
        id,
        otpHash: this.security.hashOtp(otp, { ...binding, challengeId: id }),
        deliveryExpiresAt,
        expiresAt: deliveryExpiresAt,
        purgeAt: new Date(deliveryExpiresAt.getTime() + OTP_CONFIG.METADATA_RETENTION_MS),
      }, context);
      return { challenge, dispatch: true };
    });

    const { challenge, dispatch } = issuance;
    if (!dispatch) return { challengeId: challenge.id, channel: challenge.channel, delivery: "accepted" };

    // Providers run once, after commit. A database transaction retry never repeats delivery.
    const delivery = await this.deliver(challenge, otp);
    const now = new Date();
    if (delivery.accepted && now < challenge.deliveryExpiresAt) {
      const activated = await this.challenges.recordDeliveryAccepted(challenge.id, {
        providerMessageId: delivery.providerMessageId,
        acceptedAt: now,
        expiresAt: new Date(now.getTime() + OTP_CONFIG.VALIDITY_MS),
        now,
      });
      if (activated) return { challengeId: challenge.id, channel: challenge.channel, delivery: "accepted" };
    } else {
      await this.challenges.recordDeliveryFailed(
        challenge.id, now, new Date(now.getTime() + OTP_CONFIG.METADATA_RETENTION_MS),
      );
    }

    return { challengeId: challenge.id, channel: challenge.channel, delivery: "failed" };
  }

  private async deliver(challenge: IOtpChallenge, otp: string): Promise<ISmsDeliveryResult> {
    const remaining = challenge.deliveryExpiresAt.getTime() - Date.now();
    if (remaining <= 0) return failedDelivery;

    const provider = challenge.channel === OtpChannel.EMAIL ? this.email : this.sms;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<ISmsDeliveryResult>((resolve) => {
        timer = setTimeout(() => resolve(failedDelivery), remaining);
      });
      const send = provider.sendOtp({ destination: challenge.destination, purpose: challenge.purpose, otp });
      return await Promise.race([send, timeout]);
    } catch {
      return failedDelivery;
    } finally {
      clearTimeout(timer);
    }
  }
}
