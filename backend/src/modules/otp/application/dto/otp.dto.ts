import type { OtpChannel } from "../../../../shared/constants/enums/index.js";

export interface IOtpDeliveryDTO {
  challengeId: string;
  channel: OtpChannel;
  delivery: "accepted" | "failed";
}

export interface IVerifyOtpDTO {
  challengeId: string;
  otp: string;
}

export interface IOtpVerificationDTO {
  challengeId: string;
  verified: true;
  proofExpiresIn: number;
}

export interface IRevisedOtpReferenceDTO {
  challengeId: string;
  generation: number;
}

export interface IRevisedOtpIssueDTO {
  requestId: string;
}

export interface IRevisedOtpResendDTO extends IRevisedOtpIssueDTO, IRevisedOtpReferenceDTO {}

export type IRevisedOtpDeliveryDTO =
  | (IRevisedOtpReferenceDTO & { channel: OtpChannel.SMS; delivery: "accepted" })
  | { channel: OtpChannel.SMS; delivery: "failed" | "uncertain" };

export interface IVerifyRevisedOtpDTO extends IRevisedOtpReferenceDTO {
  otp: string;
}

export interface IRevisedOtpVerificationDTO extends IOtpVerificationDTO, IRevisedOtpReferenceDTO {}
