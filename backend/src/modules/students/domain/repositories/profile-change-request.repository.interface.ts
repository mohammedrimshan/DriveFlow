import type {
  ProfileChangeRequestStatus,
  ProfileChangeRequestType,
} from "../../../../shared/constants/enums/index.js";
import type { IBaseRepository } from "../../../../shared/interfaces/base.repository.interface.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type {
  IContactReplacement,
  IProfileChangeRequest,
  IProfileFieldChange,
} from "../entities/profile-change-request.entity.js";
import type { IReviewEvent } from "../entities/review-event.entity.js";

type ProfileChangeRequestIdentity = Pick<
  IProfileChangeRequest,
  "studentProfileId" | "requestedByUserId" | "baseProfileRevision" | "reason"
>;

export type CreateProfileChangeRequestData = ProfileChangeRequestIdentity & (
  | {
      requestType: ProfileChangeRequestType.PROFILE_DETAILS;
      changes: readonly IProfileFieldChange[];
    }
  | {
      requestType: ProfileChangeRequestType.PHONE_REPLACEMENT;
      contactReplacement: IContactReplacement;
    }
);

type PendingReview = {
  expectedStatus: ProfileChangeRequestStatus.PENDING;
  expectedReviewerId: null;
};

type AssignedReview = {
  expectedStatus: ProfileChangeRequestStatus.UNDER_REVIEW;
  expectedReviewerId: string;
};

type AwaitingConfirmation = {
  expectedStatus: ProfileChangeRequestStatus.AWAITING_CONFIRMATION;
  expectedReviewerId: string;
};

type ProfileChangeTransition =
  | (PendingReview & { action: "startReview"; reviewerId: string })
  | (PendingReview & { action: "cancel"; requestedByUserId: string })
  | (AssignedReview & { action: "reassignReviewer"; reviewerId: string })
  | (AssignedReview & { action: "approveProfileDetails" })
  | (AssignedReview & { action: "reject"; reason: string })
  | (AssignedReview & { action: "authorizeContact"; confirmationExpiresAt: Date })
  | (AwaitingConfirmation & { action: "confirmContact"; expectedSecurityVersion: number })
  | (AwaitingConfirmation & { action: "expireContact" });

export interface IProfileChangeRequestRepository
  extends IBaseRepository<IProfileChangeRequest, CreateProfileChangeRequestData> {
  create(
    data: CreateProfileChangeRequestData,
    context?: ITransactionContext,
  ): Promise<IProfileChangeRequest>;

  findById(id: string, context?: ITransactionContext): Promise<IProfileChangeRequest | null>;

  findByIdAndStudentProfileId(
    id: string,
    studentProfileId: string,
    context?: ITransactionContext,
  ): Promise<IProfileChangeRequest | null>;

  findActiveByStudentProfileId(
    studentProfileId: string,
    context?: ITransactionContext,
  ): Promise<IProfileChangeRequest | null>;

  // Apply the action only from the expected state and append the audit event in the same write.
  // Confirmation requires a live deadline. Expiration requires an elapsed deadline.
  transition(
    condition: { id: string; expectedBaseProfileRevision: number; now: Date },
    transition: ProfileChangeTransition,
    event: IReviewEvent,
    context: ITransactionContext,
  ): Promise<IProfileChangeRequest | null>;
}
