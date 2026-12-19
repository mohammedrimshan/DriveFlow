import type { OtpPurpose } from "../../../../shared/constants/enums/index.js";

export interface ISmsOtpMessage {
  destination: string;
  otp: string;
  purpose: OtpPurpose;
}

/**
 * Provider acceptance describes acceptance of the delivery request. Handset receipt and
 * ownership verification are separate events. Ambiguous acceptance remains uncertain.
 */
export type ISmsDeliveryResult =
  | { outcome: "accepted"; providerMessageId: string | null }
  | { outcome: "failed" }
  | { outcome: "uncertain" };

export type RevisedSmsDeliveryResult = ISmsDeliveryResult;

export interface ISmsService {
  sendOtp(message: ISmsOtpMessage, signal?: AbortSignal): Promise<ISmsDeliveryResult>;
}
