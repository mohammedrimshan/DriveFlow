import type {
  ISmsDeliveryResult,
  ISmsOtpMessage,
  ISmsService,
} from "../../modules/otp/domain/services/sms.service.interface.js";
import { ErrorMessage } from "../../shared/constants/enums/index.js";

export class FakeSmsService implements ISmsService {
  private readonly deliveries: ISmsOtpMessage[] = [];

  constructor(runtime: string, private readonly accepted = true) {
    if (runtime !== "test" || !this.isTestRuntime()) {
      throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    }
  }

  get sentMessages(): readonly Readonly<ISmsOtpMessage>[] {
    return this.deliveries.map((message) => ({ ...message }));
  }

  async sendOtp(message: ISmsOtpMessage): Promise<ISmsDeliveryResult> {
    if (!this.isTestRuntime()) {
      throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    }

    this.deliveries.push({ ...message });
    return { accepted: this.accepted, providerMessageId: this.accepted ? `fake-${this.deliveries.length}` : null };
  }

  private isTestRuntime(): boolean {
    const runtime = process.env.NODE_ENV;
    return runtime === undefined || runtime === "test";
  }
}
