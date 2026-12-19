import { OTP_CONFIG } from "../../../../config/otp.config.js";
import { OtpStatus } from "../../../../shared/constants/enums/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { IOtpChallengeRepository, IRevisedOtpChallengeRepository } from "../../domain/repositories/otp-challenge.repository.interface.js";
import type { IOtpSecurityService } from "../../domain/services/otp-security.service.interface.js";
import type { IRevisedOtpReferenceDTO } from "../dto/otp.dto.js";
import { isOtpId, isOtpGeneration, matchesOtpOperation, matchesRevisedOtpOperation, resolveOtpOperation,
  resolveRevisedOtpOperation, type ResolveOtpAuthorization, type ResolveRevisedOtpAuthorization } from "./otp-authorization.js";
import { invalidOtp } from "./otp-errors.js";

export class OtpProofConsumptionService {
  constructor(private readonly challenges: IOtpChallengeRepository, private readonly security: IOtpSecurityService,
    private readonly revisedChallenges?: IRevisedOtpChallengeRepository) {}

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

  // The caller must consume and perform the protected business write in one transaction,
  // propagating any failure. Each retry resolves and fences the authoritative parent anew.
  async consumeRevised(reference: IRevisedOtpReferenceDTO, authorization: ResolveRevisedOtpAuthorization,
    context: ITransactionContext): Promise<void> {
    const challenges = this.revisedChallenges;
    if (!challenges || !context || !reference || !isOtpId(reference.challengeId) ||
      !isOtpGeneration(reference.generation)) throw invalidOtp();
    const operation = await resolveRevisedOtpOperation(authorization, this.security, context);
    const challenge = await challenges.findRevisedByBinding(operation, context);
    const now = new Date();
    if (!challenge || !matchesRevisedOtpOperation(challenge, operation) || challenge.id !== reference.challengeId ||
      challenge.generation !== reference.generation || challenge.status !== OtpStatus.VERIFIED || challenge.consumedAt !== null ||
      !challenge.proofExpiresAt || challenge.proofExpiresAt <= now || operation.authorizationExpiresAt <= now) throw invalidOtp();

    const consumed = await challenges.consumeRevisedProof({ ...operation, id: challenge.id, now,
      expectedRevision: challenge.revision, expectedGeneration: challenge.generation }, context);
    if (!consumed) throw invalidOtp();
  }
}
