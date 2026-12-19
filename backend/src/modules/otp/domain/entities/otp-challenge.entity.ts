import type {
  OtpChannel,
  OtpPurpose,
  OtpStatus,
  OtpSubjectType,
} from "../../../../shared/constants/enums/index.js";

export interface IOtpDeliveryInformation {
  providerMessageId: string | null;
  acceptedAt: Date | null;
  failedAt: Date | null;
}

export interface IOtpChallenge {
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
