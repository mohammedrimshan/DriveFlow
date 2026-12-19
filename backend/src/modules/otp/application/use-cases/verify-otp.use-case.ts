import { OTP_CONFIG } from "../../../../config/otp.config.js";
import { OtpStatus } from "../../../../shared/constants/enums/index.js";
import type { ITransactionManager } from "../../../../shared/interfaces/transaction-manager.interface.js";
import type { IOtpChallengeRepository, IRevisedOtpChallengeRepository } from "../../domain/repositories/otp-challenge.repository.interface.js";
import type { IOtpSecurityService } from "../../domain/services/otp-security.service.interface.js";
import type { IOtpVerificationDTO, IVerifyOtpDTO, IVerifyRevisedOtpDTO, IRevisedOtpVerificationDTO } from "../dto/otp.dto.js";
import { isOtpId, isOtpGeneration, matchesOtpOperation, matchesRevisedOtpOperation, resolveOtpOperation,
  resolveRevisedOtpOperation, type ResolveOtpAuthorization, type ResolveRevisedOtpAuthorization } from "../services/otp-authorization.js";
import { expiredOtp, invalidOtp, otpConflict, otpRateLimited, runOtpTransaction } from "../services/otp-errors.js";
import type { OtpRateLimits } from "../services/otp-rate-limits.js";

export class VerifyOtpUseCase {
  constructor(
    private readonly challenges: IOtpChallengeRepository,
    private readonly limits: OtpRateLimits,
    private readonly security: IOtpSecurityService,
    private readonly transactions: ITransactionManager,
    private readonly revisedChallenges?: IRevisedOtpChallengeRepository,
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

  /** Revised verification is available only to a trusted workflow with a parent-fencing resolver.
   * Transport request throttling remains required even for malformed or stale references.
   */
  async executeRevised(input: IVerifyRevisedOtpDTO, authorization: ResolveRevisedOtpAuthorization): Promise<IRevisedOtpVerificationDTO> {
    const challenges = this.revisedChallenges;
    if (!challenges || typeof authorization !== "function" || !input || !isOtpId(input.challengeId) ||
      !isOtpGeneration(input.generation) || typeof input.otp !== "string" ||
      input.otp.length !== OTP_CONFIG.LENGTH || /[^0-9]/.test(input.otp)) throw invalidOtp();

    type Outcome = { outcome: "incorrect" } | { outcome: "verified"; proofExpiresAt: Date };
    const result = await runOtpTransaction<Outcome>(this.transactions, async (context) => {
      const operation = await resolveRevisedOtpOperation(authorization, this.security, context);
      const challenge = await challenges.findRevisedByBinding(operation, context);

      // Sample after authoritative resolution and the challenge read, anew on every retry.
      const now = new Date();
      if (operation.authorizationExpiresAt <= now) throw invalidOtp();
      // A stale reference is still subject to existing aggregate throttling, but it
      // can neither charge a newer generation nor write aggregate failure events.
      const checked = await this.limits.checkRevisedVerification(operation, now, context);
      if (!challenge || !matchesRevisedOtpOperation(challenge, operation) || challenge.id !== input.challengeId ||
        challenge.generation !== input.generation) throw invalidOtp();
      if (challenge.status === OtpStatus.LOCKED) throw otpRateLimited(true);
      if (challenge.status === OtpStatus.EXPIRED ||
        (challenge.status === OtpStatus.ACTIVE && challenge.expiresAt <= now)) throw expiredOtp();
      if (challenge.status !== OtpStatus.ACTIVE || challenge.otpHash === null || challenge.consumedAt !== null) throw invalidOtp();
      if (challenge.failedAttempts >= OTP_CONFIG.MAX_INCORRECT_ATTEMPTS_PER_CHALLENGE) throw otpRateLimited(true);

      const condition = { ...operation, id: challenge.id, now,
        expectedRevision: challenge.revision, expectedGeneration: challenge.generation,
        expectedOtpHash: challenge.otpHash, expectedFailedAttempts: challenge.failedAttempts };
      const correct = this.security.verifyRevisedOtp(input.otp, {
        ...operation, challengeId: challenge.id, generation: challenge.generation,
      }, challenge.otpHash);
      if (!correct) {
        await this.limits.recordVerificationFailure(checked, now, context);
        if (!await challenges.recordRevisedFailedAttempt(condition, context)) throw otpConflict();
        return { outcome: "incorrect" };
      }

      const verified = await challenges.markRevisedVerified(condition, context);
      if (!verified || !verified.proofExpiresAt) throw otpConflict();
      return { outcome: "verified", proofExpiresAt: verified.proofExpiresAt };
    });
    // The incorrect attempt is committed, including persistent aggregates, before reporting it.
    if (result.outcome === "incorrect") throw invalidOtp();
    return { challengeId: input.challengeId, generation: input.generation, verified: true,
      proofExpiresIn: Math.max(0, Math.floor((result.proofExpiresAt.getTime() - Date.now()) / 1000)) };
  }
}
