import type {
  OtpChannel,
  OtpPurpose,
  OtpRateLimitScope,
  OtpSubjectType,
} from "../../../../shared/constants/enums/index.js";

export interface IOtpOperationIdentity {
  channel: OtpChannel;
  purpose: OtpPurpose;
  subjectType: OtpSubjectType;
  subjectId: string;
  destination: string; // Canonical destination from the authorized operation.
}

export interface IOtpHashContext extends IOtpOperationIdentity {
  challengeId: string;
}

export interface IOtpSecurityService {
  generateOtp(): string;
  generateRegistrationOtps(): { emailOtp: string; smsOtp: string };
  hashOtp(otp: string, context: IOtpHashContext): string;
  verifyOtp(otp: string, context: IOtpHashContext, expectedHash: string | null): boolean;

  // The caller supplies an ordered tuple derived from authorized server-side operation state.
  hashOperationBinding(identity: IOtpOperationIdentity, operation: readonly [string, ...string[]]): string;

  hashRateLimitScope(scope: OtpRateLimitScope, identifier: string, channel?: OtpChannel): string;
}
