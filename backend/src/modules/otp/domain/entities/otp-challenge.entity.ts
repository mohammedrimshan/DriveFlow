import type {
  OtpChannel,
  OtpPurpose,
  OtpStatus,
  OtpSubjectType,
} from "../../../../shared/constants/enums/index.js";
import type { REVISED_OTP_VERSIONS } from "../../../../config/otp.config.js";
import type { RevisedOtpOperationIdentity } from "../services/otp-security.service.interface.js";

export interface IOtpDeliveryInformation {
  providerMessageId: string | null;
  acceptedAt: Date | null;
  failedAt: Date | null;
}

export interface IOtpChallenge {
  // Legacy records are unversioned. Revised records must use the separate contract below.
  policyVersion?: never;
  bindingVersion?: never;
  id: string;
  purpose: OtpPurpose;
  channel: OtpChannel;
  destination: string;
  subjectType: OtpSubjectType;
  subjectId: string;
  bindingDigest: string;
  otpHash: string | null;
  status: OtpStatus;
  failedAttempts: number;
  deliveryInformation: IOtpDeliveryInformation | null;
  deliveryExpiresAt: Date;
  expiresAt: Date;
  verifiedAt: Date | null;
  proofExpiresAt: Date | null;
  consumedAt: Date | null;
  purgeAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface IPendingOtpDelivery {
  readonly generation: number;
  readonly requestIdDigest: string;
  readonly dispatchOwnerDigest: string;
  readonly otpHash: string;
  readonly reservedAt: Date;
  readonly deliveryExpiresAt: Date;
}

export interface IOtpIssueHistoryEntry {
  readonly generation: number;
  readonly requestIdDigest: string;
  readonly outcome: "pending" | "accepted" | "failed" | "uncertain" | "invalidated";
  readonly occurredAt: Date;
}

/**
 * Revised challenge lifecycle contract. Persistence and enforcement are introduced in later phases.
 *
 * - Only an unexpired ACTIVE current generation can be verified. Generation zero denotes no
 *   activated code. nextGeneration is the next unallocated generation and never decreases.
 * - Pending candidates are ineligible for verification. Promotion advances the current generation
 *   atomically, invalidates the previous code and clears the pending candidate. Failed or uncertain
 *   replacements retain the previous code's original deadline. Late or cancelled candidates cannot
 *   be promoted. No plaintext OTP is persisted in any field.
 * - A successful verification or lock cancels pending delivery. Expiry and proof expiry are bounded
 *   by authorizationExpiresAt. A consumed operation cannot be reopened under the same binding.
 * - generation is included in the public challenge reference and code hash. revision is the internal
 *   compare-and-set version; operationBindingRevision is the parent operation's authorization
 *   revision, distinct from both. Policy version 2 identifies this lifecycle; binding version 3
 *   identifies the revised cryptographic identity format (implemented later).
 * - Incorrect attempts and their persistent aggregate counters commit together. If they advance
 *   revision during delivery, finalization must re-read and re-evaluate the exact same pending
 *   generation and owner against the current state. A non-locking attempt must not silently discard
 *   the candidate. Only successful promotion starts a new generation's per-code attempt counter;
 *   aggregate counters are never reset by promotion. A lock or verified proof prevents promotion.
 * - issueHistory is bounded by OTP_CONFIG.MAX_ISSUE_HISTORY_ENTRIES, with one entry per reserved
 *   send. Update the entry's outcome, do not append an event for every transition. Retain request
 *   digests for the entire authorized operation; reject new reservations when the bound is reached.
 *   Retain the record through authorization expiry plus metadata retention. Cleanup cannot reopen
 *   an authorized operation or allow a previously issued request to dispatch.
 */
export type IRevisedOtpChallenge = Omit<IOtpChallenge, "policyVersion" | "bindingVersion" | "purpose" | "channel" | "subjectType"> &
  RevisedOtpOperationIdentity & {
    policyVersion: typeof REVISED_OTP_VERSIONS.POLICY;
    bindingVersion: typeof REVISED_OTP_VERSIONS.BINDING;
    generation: number;
    nextGeneration: number;
    revision: number;
    operationBindingRevision: number;
    authorizationExpiresAt: Date;
    pendingDelivery: IPendingOtpDelivery | null;
    issueHistory: readonly IOtpIssueHistoryEntry[];
  };
