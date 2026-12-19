import type { OtpPurpose } from "../../../../shared/constants/enums/index.js";

export interface IEmailOtpMessage {
  destination: string;
  otp: string;
  purpose: OtpPurpose;
}

export interface IEmailOtpService {
  sendOtp(message: IEmailOtpMessage): Promise<{ accepted: boolean; providerMessageId: string | null }>;
}
