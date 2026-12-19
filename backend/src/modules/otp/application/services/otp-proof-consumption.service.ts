import { OTP_CONFIG } from "../../../../config/otp.config.js";
import { OtpStatus } from "../../../../shared/constants/enums/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { IOtpChallengeRepository } from "../../domain/repositories/otp-challenge.repository.interface.js";
import type { IOtpSecurityService } from "../../domain/services/otp-security.service.interface.js";
import { isOtpId, matchesOtpOperation, resolveOtpOperation, type ResolveOtpAuthorization } from "./otp-authorization.js";
import { invalidOtp } from "./otp-errors.js";

export class OtpProofConsumptionService {
  constructor(private readonly challenges: IOtpChallengeRepository, private readonly security: IOtpSecurityService) {}

  // Call sequentially for both channels with the same context. Let any failure escape the callback.
  async consume(challengeId: string, authorization: ResolveOtpAuthorization, context: ITransactionContext): Promise<void> {
    if (!context || !isOtpId(challengeId)) throw invalidOtp();

    const operation = await resolveOtpOperation(authorization, this.security, context);
    const now = new Date();
    const consumed = await this.challenges.consumeProof(
      { ...operation, id: challengeId, now },
      new Date(now.getTime() + OTP_CONFIG.METADATA_RETENTION_MS),
      context,
    );
    if (!consumed) throw invalidOtp();
  }

  async isAvailable(challengeId: string, authorization: ResolveOtpAuthorization, context: ITransactionContext): Promise<boolean> {
    if (!isOtpId(challengeId)) return false;
    const operation = await resolveOtpOperation(authorization, this.security, context);
    const challenge = await this.challenges.findById(challengeId, context);
    return challenge !== null && matchesOtpOperation(challenge, operation) &&
      challenge.status === OtpStatus.VERIFIED && challenge.consumedAt === null &&
      challenge.proofExpiresAt !== null && challenge.proofExpiresAt.getTime() > Date.now();
  }
}
