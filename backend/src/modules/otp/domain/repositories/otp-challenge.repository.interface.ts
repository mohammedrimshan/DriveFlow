import type { OtpStatus } from "../../../../shared/constants/enums/index.js";
import type { IBaseRepository } from "../../../../shared/interfaces/base.repository.interface.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { IOtpChallenge, IPendingOtpDelivery, IRevisedOtpChallenge } from "../entities/otp-challenge.entity.js";
import type { RevisedOtpOperationIdentity } from "../services/otp-security.service.interface.js";

type OtpOperation = Pick<
  IOtpChallenge,
  "purpose" | "channel" | "destination" | "subjectType" | "subjectId" | "bindingDigest"
>;

export type CreateOtpChallengeData = OtpOperation & Pick<
  IOtpChallenge,
  "id" | "deliveryExpiresAt" | "expiresAt" | "purgeAt"
> & { otpHash: string };

type LiveOtpStatus = OtpStatus.PENDING_DELIVERY | OtpStatus.ACTIVE | OtpStatus.VERIFIED;

interface IActiveOtpCondition extends OtpOperation {
  id: string;
  expectedOtpHash: string;
  expectedFailedAttempts: number;
  now: Date;
}

export interface IOtpChallengeRepository
  extends IBaseRepository<IOtpChallenge, CreateOtpChallengeData> {
  create(data: CreateOtpChallengeData, context?: ITransactionContext): Promise<IOtpChallenge>;

  findById(id: string, context?: ITransactionContext): Promise<IOtpChallenge | null>;

  findLiveBySubjectPurposeAndChannel(
    subject: Pick<IOtpChallenge, "subjectType" | "subjectId" | "purpose" | "channel">,
    context?: ITransactionContext,
  ): Promise<IOtpChallenge | null>;

  // Activate only a pending delivery whose deadline has not passed at write time.
  recordDeliveryAccepted(
    id: string,
    delivery: { providerMessageId: string | null; acceptedAt: Date; expiresAt: Date; now: Date },
    context?: ITransactionContext,
  ): Promise<IOtpChallenge | null>;

  recordDeliveryFailed(
    id: string,
    failedAt: Date,
    purgeAt: Date,
    context?: ITransactionContext,
  ): Promise<IOtpChallenge | null>;

  // Increment only on a matching unexpired active challenge below the cap.
  // Locking clears the OTP hash and sets the terminal purge deadline.
  recordFailedAttempt(
    condition: IActiveOtpCondition,
    limit: { maximumAttempts: number; lockedPurgeAt: Date },
    context: ITransactionContext,
  ): Promise<IOtpChallenge | null>;

  markVerified(
    condition: IActiveOtpCondition,
    proof: { expiresAt: Date; purgeAt: Date },
    context: ITransactionContext,
  ): Promise<IOtpChallenge | null>;

  // Match the bound operation and consume only an unexpired, unconsumed verified proof.
  consumeProof(
    condition: OtpOperation & { id: string; now: Date },
    purgeAt: Date,
    context: ITransactionContext,
  ): Promise<IOtpChallenge | null>;

  invalidate(
    condition: OtpOperation & { id: string; expectedStatus: LiveOtpStatus },
    purgeAt: Date,
    context: ITransactionContext,
  ): Promise<IOtpChallenge | null>;

  expire(
    condition: OtpOperation & { id: string; expectedStatus: LiveOtpStatus; now: Date },
    purgeAt: Date,
    context: ITransactionContext,
  ): Promise<IOtpChallenge | null>;
}

export type RevisedOtpBinding = RevisedOtpOperationIdentity & Pick<IRevisedOtpChallenge,
  "policyVersion" | "bindingVersion" | "bindingDigest" | "operationBindingRevision" | "authorizationExpiresAt">;

export type RevisedOtpCondition = RevisedOtpBinding & {
  id: string;
  expectedRevision: number;
  expectedGeneration: number;
  now: Date;
};

export type RevisedOtpCandidate = Pick<IPendingOtpDelivery,
  "generation" | "requestIdDigest" | "dispatchOwnerDigest" | "otpHash">;

export type RevisedOtpDeliveryCondition = RevisedOtpCondition & {
  candidateGeneration: number;
  requestIdDigest: string;
  dispatchOwnerDigest: string;
};

export type RevisedOtpVerificationCondition = RevisedOtpCondition & {
  expectedOtpHash: string;
  expectedFailedAttempts: number;
};

/**
 * Versioned operations of the same repository. The caller must rederive the binding
 * and fence the authoritative parent within the supplied transaction; a stored digest
 * alone is not authorization. Reserve rate-limit budgets and the candidate together
 * using OtpRateLimits.reserveRevisedCandidate, and let every rejection abort that transaction.
 * Only the caller receiving a committed new reservation may dispatch the code. A read or
 * repeated request does not grant dispatch ownership. No provider calls belong in callbacks.
 * Verification callers must check aggregate limits and commit the failure bucket updates
 * together with recordRevisedFailedAttempt. A verified/consumed proof does not authorize
 * any parent operation until its corresponding business transaction commits.
 */
export interface IRevisedOtpChallengeRepository {
  findRevisedByBinding(binding: RevisedOtpBinding, context: ITransactionContext): Promise<IRevisedOtpChallenge | null>;
  reserveInitial(binding: RevisedOtpBinding, id: string, candidate: RevisedOtpCandidate, now: Date,
    context: ITransactionContext): Promise<IRevisedOtpChallenge>;
  reserveReplacement(condition: RevisedOtpCondition, candidate: RevisedOtpCandidate,
    context: ITransactionContext): Promise<IRevisedOtpChallenge | null>;
  promoteCandidate(condition: RevisedOtpDeliveryCondition, providerMessageId: string | null,
    context: ITransactionContext): Promise<IRevisedOtpChallenge | null>;
  settleCandidateFailure(condition: RevisedOtpDeliveryCondition, outcome: "failed" | "uncertain",
    context: ITransactionContext): Promise<IRevisedOtpChallenge | null>;
  recordRevisedFailedAttempt(condition: RevisedOtpVerificationCondition,
    context: ITransactionContext): Promise<IRevisedOtpChallenge | null>;
  markRevisedVerified(condition: RevisedOtpVerificationCondition,
    context: ITransactionContext): Promise<IRevisedOtpChallenge | null>;
  consumeRevisedProof(condition: RevisedOtpCondition, context: ITransactionContext): Promise<IRevisedOtpChallenge | null>;
  invalidateRevised(condition: RevisedOtpCondition, context: ITransactionContext): Promise<IRevisedOtpChallenge | null>;
  expireRevised(condition: RevisedOtpCondition, context: ITransactionContext): Promise<IRevisedOtpChallenge | null>;
}
