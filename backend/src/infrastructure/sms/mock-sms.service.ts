import { OTP_CONFIG } from "../../config/otp.config.js";
import type {
  ISmsDeliveryResult,
  ISmsOtpMessage,
  ISmsService,
} from "../../modules/otp/domain/services/sms.service.interface.js";
import { ErrorMessage, OtpPurpose } from "../../shared/constants/enums/index.js";

export class MockSmsService implements ISmsService {
  constructor(runtime: string, private readonly terminalWrite = (line: string): void => {
    process.stdout.write(line + "\n");
  }) {
    if (runtime !== "development" || !this.isDevelopmentRuntime()) {
      throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    }
  }

  async sendOtp(message: ISmsOtpMessage): Promise<ISmsDeliveryResult> {
    if (!this.isDevelopmentRuntime()) {
      throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    }

    if (message.otp.length !== OTP_CONFIG.LENGTH || /[^0-9]/.test(message.otp) ||
      !Object.values(OtpPurpose).includes(message.purpose)) {
      throw new Error(ErrorMessage.INVALID_OTP);
    }

    // This development-only terminal channel intentionally excludes the destination.
    this.terminalWrite(`[Development SMS simulation — no SMS sent] ${message.purpose}: ${message.otp}`);
    return { accepted: true, providerMessageId: null };
  }

  private isDevelopmentRuntime(): boolean {
    const runtime = process.env.NODE_ENV;
    return runtime === undefined || runtime === "development";
  }
}
