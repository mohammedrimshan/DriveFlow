import { OTP_CONFIG } from "../../../../config/otp.config.js";
import { OtpStatus } from "../../../../shared/constants/enums/index.js";
import type { ITransactionManager } from "../../../../shared/interfaces/transaction-manager.interface.js";
import type { IOtpChallengeRepository } from "../../domain/repositories/otp-challenge.repository.interface.js";
import type { IOtpSecurityService } from "../../domain/services/otp-security.service.interface.js";
import type { IOtpVerificationDTO, IVerifyOtpDTO } from "../dto/otp.dto.js";
import { isOtpId, matchesOtpOperation, resolveOtpOperation, type ResolveOtpAuthorization } from "../services/otp-authorization.js";
import { expiredOtp, invalidOtp, otpConflict, otpRateLimited, runOtpTransaction } from "../services/otp-errors.js";
import type { OtpRateLimits } from "../services/otp-rate-limits.js";

export class VerifyOtpUseCase {
  constructor(
    private readonly challenges: IOtpChallengeRepository,
    private readonly limits: OtpRateLimits,
    private readonly security: IOtpSecurityService,
    private readonly transactions: ITransactionManager,
  ) {}

  async execute(input: IVerifyOtpDTO, authorization: ResolveOtpAuthorization): Promise<IOtpVerificationDTO> {
    if (!isOtpId(input.challengeId) || typeof input.otp !== "string" ||
      input.otp.length !== OTP_CONFIG.LENGTH || /[^0-9]/.test(input.otp)) {
      throw invalidOtp();
    }

    const verified = await runOtpTransaction(this.transactions, async (context) => {
      const operation = await resolveOtpOperation(authorization, this.security, context);
      const challenge = await this.challenges.findById(input.challengeId, context);
      if (!challenge || !matchesOtpOperation(challenge, operation)) throw invalidOtp();

      const now = new Date();
      if (challenge.status === OtpStatus.LOCKED) throw otpRateLimited(true);
      if (challenge.status === OtpStatus.EXPIRED ||
        (challenge.status === OtpStatus.ACTIVE && challenge.expiresAt <= now)) throw expiredOtp();
      if (challenge.status !== OtpStatus.ACTIVE || challenge.otpHash === null) throw invalidOtp();

      const checked = await this.limits.checkVerification(operation, now, context);
      const condition = {
        ...operation, id: challenge.id, now,
        expectedOtpHash: challenge.otpHash, expectedFailedAttempts: challenge.failedAttempts,
      };
      if (!this.security.verifyOtp(input.otp, { ...operation, challengeId: challenge.id }, challenge.otpHash)) {
        await this.limits.recordVerificationFailure(checked, now, context);
        const updated = await this.challenges.recordFailedAttempt(condition, {
          maximumAttempts: OTP_CONFIG.MAX_INCORRECT_ATTEMPTS_PER_CHALLENGE,
          lockedPurgeAt: new Date(now.getTime() + OTP_CONFIG.METADATA_RETENTION_MS),
        }, context);
        if (!updated) throw otpConflict();
        return false;
      }

      const expiresAt = new Date(now.getTime() + OTP_CONFIG.PROOF_VALIDITY_MS);
      const updated = await this.challenges.markVerified(condition, {
        expiresAt, purgeAt: new Date(expiresAt.getTime() + OTP_CONFIG.METADATA_RETENTION_MS),
      }, context);
      if (!updated) throw otpConflict();
      return true;
    });

    // Wrong-code errors are surfaced after the transaction commits both attempt counters.
    if (!verified) throw invalidOtp();
    return { challengeId: input.challengeId, verified: true, proofExpiresIn: OTP_CONFIG.PROOF_VALIDITY_MS / 1000 };
  }
}
