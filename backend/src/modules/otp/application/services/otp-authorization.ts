import { isIP } from "node:net";
import { z } from "zod";

import { REVISED_OTP_VERSIONS } from "../../../../config/otp.config.js";
import { OtpChannel, OtpPurpose, OtpSubjectType } from "../../../../shared/constants/enums/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import { normalizeIndianMobile } from "../../../../shared/validators/indian-mobile.validator.js";
import type { IOtpChallenge, IRevisedOtpChallenge } from "../../domain/entities/otp-challenge.entity.js";
import type { IOtpOperationIdentity, IOtpSecurityService, RevisedOtpBindingContext } from "../../domain/services/otp-security.service.interface.js";
import { invalidOtp } from "./otp-errors.js";

export interface IAuthorizedOtpContext extends IOtpOperationIdentity {
  // Server-derived operation identity, including the relevant contact revision for a draft.
  operation: readonly [string, ...string[]];
  clientIp: string;
}

// A future revised resolver must derive these fields from the current authorized parent,
// not from request payloads. Decoy recovery attempts cannot supply this eligible-account context.
export type RevisedOtpAuthorization = RevisedOtpBindingContext & {
  policyVersion: typeof REVISED_OTP_VERSIONS.POLICY;
  clientIp: string;
};

/** Trusted server-side integration only. Resolve current credentials and eligible parent/account
 * state, and conditionally write/fence every revocable authorization dependency in this
 * transaction. A snapshot read alone is insufficient. Return null if any guard fails.
 * The fence must preserve the immutable operation binding revision and expiry. The resolver
 * must derive clientIp from trusted transport context and must never accept authorization
 * claims from the public OTP DTO. It is invoked again on every transaction retry.
 */
export type ResolveRevisedOtpAuthorization = (context: ITransactionContext) => Promise<RevisedOtpAuthorization | null>;

// The calling application supplies this resolver after enforcing route, account and record authorization.
// It must re-read or guard concurrent authorization changes within the supplied transaction.
export type ResolveOtpAuthorization = (
  context: ITransactionContext, resendChannel?: OtpChannel,
) => Promise<IAuthorizedOtpContext | null>;

export type BoundOtpOperation = IOtpOperationIdentity & { bindingDigest: string; clientIp: string };

// Only authoritative parent authorization and the generation-aware binding service may
// construct this value. The future orchestration must rederive it within each transaction.
export type RevisedBoundOtpOperation = RevisedOtpAuthorization & { bindingDigest: string };

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());
const objectIdPattern = /^[a-f0-9]{24}$/;

export function isOtpId(value: unknown): value is string {
  return typeof value === "string" && value.length === 24 && objectIdPattern.test(value);
}

export function isOtpGeneration(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function normalizeTrustedOtpIp(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (isIP(value) === 4) return value;
  if (isIP(value) !== 6 || value.includes("%")) return null;
  const canonical = new URL(`http://[${value}]/`).hostname.slice(1, -1);
  // IPv4 and its IPv4-mapped IPv6 representation must use the same bucket.
  const mapped = /^::ffff:([a-f0-9]{1,4}):([a-f0-9]{1,4})$/.exec(canonical);
  if (!mapped) return canonical;
  const high = Number.parseInt(mapped[1], 16);
  const low = Number.parseInt(mapped[2], 16);
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}

function supported(identity: IOtpOperationIdentity): boolean {
  // This resolver is legacy-only. Revised purposes require the versioned authorization
  // path and must not be enabled here ahead of revised lifecycle and binding enforcement.
  switch (identity.purpose) {
    case OtpPurpose.STUDENT_ACCOUNT_ACTIVATION:
      return identity.subjectType === OtpSubjectType.REGISTRATION_DRAFT &&
        (identity.channel === OtpChannel.EMAIL || identity.channel === OtpChannel.SMS);
    case OtpPurpose.STAFF_ASSISTED_ACTIVATION:
      return identity.subjectType === OtpSubjectType.REGISTRATION_DRAFT && identity.channel === OtpChannel.SMS;
    case OtpPurpose.PHONE_VERIFICATION:
      return identity.subjectType === OtpSubjectType.USER && identity.channel === OtpChannel.SMS;
    case OtpPurpose.PHONE_CHANGE:
      return identity.subjectType === OtpSubjectType.PROFILE_CHANGE_REQUEST && identity.channel === OtpChannel.SMS;
    default:
      return false;
  }
}

export async function resolveOtpOperation(
  authorization: ResolveOtpAuthorization, security: IOtpSecurityService, context: ITransactionContext,
): Promise<BoundOtpOperation> {
  const authorized = await authorization(context);
  if (!authorized || !supported(authorized) || !isOtpId(authorized.subjectId) ||
    !authorized.clientIp.trim() || !authorized.operation.length || authorized.operation.some((part) => !part.length)) {
    throw invalidOtp();
  }

  const destination = authorized.channel === OtpChannel.EMAIL
    ? emailSchema.safeParse(authorized.destination).data
    : normalizeIndianMobile(authorized.destination);
  if (!destination) throw invalidOtp();

  const identity = {
    purpose: authorized.purpose, channel: authorized.channel, destination,
    subjectType: authorized.subjectType, subjectId: authorized.subjectId,
  };
  return {
    ...identity,
    bindingDigest: security.hashOperationBinding(identity, authorized.operation),
    clientIp: authorized.clientIp,
  };
}

export function matchesOtpOperation(challenge: IOtpChallenge, operation: BoundOtpOperation): boolean {
  return challenge.purpose === operation.purpose && challenge.channel === operation.channel &&
    challenge.destination === operation.destination && challenge.subjectType === operation.subjectType &&
    challenge.subjectId === operation.subjectId && challenge.bindingDigest === operation.bindingDigest;
}

export async function resolveRevisedOtpOperation(
  authorization: ResolveRevisedOtpAuthorization, security: IOtpSecurityService, context: ITransactionContext,
): Promise<RevisedBoundOtpOperation> {
  if (!context || typeof authorization !== "function") throw invalidOtp();
  const authorized = await authorization(context);
  if (!authorized || authorized.policyVersion !== REVISED_OTP_VERSIONS.POLICY ||
    authorized.bindingVersion !== REVISED_OTP_VERSIONS.BINDING || authorized.channel !== OtpChannel.SMS ||
    !isOtpId(authorized.subjectId) || typeof authorized.sessionId !== "string" || !authorized.sessionId.trim() ||
    !Number.isSafeInteger(authorized.operationBindingRevision) || authorized.operationBindingRevision < 0 ||
    !(authorized.authorizationExpiresAt instanceof Date) ||
    !Number.isFinite(authorized.authorizationExpiresAt.getTime()) || authorized.authorizationExpiresAt.getTime() <= Date.now()) {
    throw invalidOtp();
  }
  const accountBound = isOtpId(authorized.accountId) && typeof authorized.securityVersion === "number" &&
    Number.isSafeInteger(authorized.securityVersion) && authorized.securityVersion >= 1;
  const validPurpose = (authorized.purpose === OtpPurpose.STUDENT_REGISTRATION &&
    authorized.subjectType === OtpSubjectType.REGISTRATION_DRAFT && authorized.accountId === null && authorized.securityVersion === null) ||
    (authorized.purpose === OtpPurpose.FORGOT_PASSWORD && authorized.subjectType === OtpSubjectType.PASSWORD_RECOVERY_SESSION && accountBound) ||
    (authorized.purpose === OtpPurpose.CHANGE_PHONE_NUMBER && authorized.subjectType === OtpSubjectType.PROFILE_CHANGE_REQUEST && accountBound);
  const destination = normalizeIndianMobile(authorized.destination);
  const clientIp = normalizeTrustedOtpIp(authorized.clientIp);
  if (!validPurpose || !destination || !clientIp) throw invalidOtp();
  const binding = { ...authorized, destination, clientIp };
  return { ...binding, bindingDigest: security.hashRevisedOperationBinding(binding) };
}

export function matchesRevisedOtpOperation(challenge: IRevisedOtpChallenge, operation: RevisedBoundOtpOperation): boolean {
  return challenge.policyVersion === operation.policyVersion && challenge.bindingVersion === operation.bindingVersion &&
    challenge.purpose === operation.purpose && challenge.channel === operation.channel &&
    challenge.destination === operation.destination && challenge.subjectType === operation.subjectType &&
    challenge.subjectId === operation.subjectId && challenge.bindingDigest === operation.bindingDigest &&
    challenge.operationBindingRevision === operation.operationBindingRevision &&
    challenge.authorizationExpiresAt.getTime() === operation.authorizationExpiresAt.getTime();
}
