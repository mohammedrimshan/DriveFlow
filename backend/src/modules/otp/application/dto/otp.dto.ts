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
