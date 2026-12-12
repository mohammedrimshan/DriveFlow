import type { OtpPurpose } from "../../../../shared/constants/enums/index.js";

export interface ISmsOtpMessage {
  destination: string;
  otp: string;
  purpose: OtpPurpose;
}

export interface ISmsDeliveryResult {
  accepted: boolean;
  providerMessageId: string | null;
}

export interface ISmsService {
  sendOtp(message: ISmsOtpMessage): Promise<ISmsDeliveryResult>;
}
