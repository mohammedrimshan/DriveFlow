import type {
  OtpChannel,
  OtpPurpose,
  OtpRateLimitScope,
  OtpSubjectType,
} from "../../../../shared/constants/enums/index.js";
import type { REVISED_OTP_VERSIONS } from "../../../../config/otp.config.js";

export interface IOtpOperationIdentity {
  channel: OtpChannel;
  purpose: OtpPurpose;
  subjectType: OtpSubjectType;
  subjectId: string;
  destination: string; // Canonical destination from the authorized operation.
}

// The direct phone-change subject remains deferred. The existing reviewed request
// is the supported subject contract until that business decision is approved.
export type RevisedOtpOperationIdentity = Omit<IOtpOperationIdentity, "channel" | "purpose" | "subjectType"> & {
  channel: OtpChannel.SMS;
} & (
  | { purpose: OtpPurpose.STUDENT_REGISTRATION; subjectType: OtpSubjectType.REGISTRATION_DRAFT }
  | { purpose: OtpPurpose.FORGOT_PASSWORD; subjectType: OtpSubjectType.PASSWORD_RECOVERY_SESSION }
  | { purpose: OtpPurpose.CHANGE_PHONE_NUMBER; subjectType: OtpSubjectType.PROFILE_CHANGE_REQUEST }
);

export interface IOtpHashContext extends IOtpOperationIdentity {
  challengeId: string;
}

// The revised hash binds the code to its allocated generation and complete authorized
// operation digest. Existing hashOtp and verifyOtp remain legacy-only.
export type RevisedOtpHashContext = RevisedOtpOperationIdentity & {
  bindingVersion: typeof REVISED_OTP_VERSIONS.BINDING;
  bindingDigest: string;
  challengeId: string;
  generation: number;
};

export type RevisedOtpBindingContext = RevisedOtpOperationIdentity & {
  bindingVersion: typeof REVISED_OTP_VERSIONS.BINDING;
  sessionId: string;
  operationBindingRevision: number;
  authorizationExpiresAt: Date;
} & (
  | { purpose: OtpPurpose.STUDENT_REGISTRATION; accountId: null; securityVersion: null }
  | { purpose: OtpPurpose.FORGOT_PASSWORD | OtpPurpose.CHANGE_PHONE_NUMBER; accountId: string; securityVersion: number }
);

export interface IOtpSecurityService {
  generateOtp(): string;
  generateRegistrationOtps(): { emailOtp: string; smsOtp: string };
  hashOtp(otp: string, context: IOtpHashContext): string;
  verifyOtp(otp: string, context: IOtpHashContext, expectedHash: string | null): boolean;

  // The caller supplies an ordered tuple derived from authorized server-side operation state.
  hashOperationBinding(identity: IOtpOperationIdentity, operation: readonly [string, ...string[]]): string;

  hashRevisedOperationBinding(context: RevisedOtpBindingContext): string;
  hashRevisedOtp(otp: string, context: RevisedOtpHashContext): string;
  verifyRevisedOtp(otp: string, context: RevisedOtpHashContext, expectedHash: string | null): boolean;
  generateReplacementOtp(current: RevisedOtpHashContext, currentHash: string): string;
  hashRevisedRequestCorrelation(bindingDigest: string, requestId: string): string;
  hashRevisedDispatchOwner(bindingDigest: string, challengeId: string, generation: number,
    requestIdDigest: string, ownerId: string): string;

  hashRateLimitScope(scope: OtpRateLimitScope, identifier: string, channel?: OtpChannel): string;
}
