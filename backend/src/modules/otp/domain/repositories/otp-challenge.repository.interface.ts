import type { OtpStatus } from "../../../../shared/constants/enums/index.js";
import type { IBaseRepository } from "../../../../shared/interfaces/base.repository.interface.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { IOtpChallenge } from "../entities/otp-challenge.entity.js";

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
