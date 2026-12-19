import type { ISmsService } from "../../modules/otp/domain/services/sms.service.interface.js";
import { FakeSmsService } from "./fake-sms.service.js";
import { MockSmsService } from "./mock-sms.service.js";
import { parseSmsEnvironment, type SmsConfig } from "./sms.config.js";

export function createSmsService(config: SmsConfig): ISmsService {
  const validated = parseSmsEnvironment(config);
  switch (validated.SMS_PROVIDER) {
    case "mock":
      return new MockSmsService(validated.NODE_ENV);
    case "fake":
      return new FakeSmsService(validated.NODE_ENV);
  }
}
