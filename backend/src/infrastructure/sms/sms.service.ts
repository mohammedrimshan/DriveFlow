import type { ISmsService } from "../../modules/otp/domain/services/sms.service.interface.js";
import { FakeSmsService } from "./fake-sms.service.js";
import { MockSmsService } from "./mock-sms.service.js";
import { assertEnabledSmsRuntime, parseSmsEnvironment, type SmsConfig } from "./sms.config.js";
import { ErrorMessage } from "../../shared/constants/enums/index.js";

export function createSmsService(config: SmsConfig): ISmsService {
  // The environment parser produces a boolean. Revalidate the normalized inputs
  // without accepting truthiness or weakening the strict environment-string contract.
  if (typeof config.SMS_DEV_SHOW_OTP !== "boolean") throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  const validated = parseSmsEnvironment({ ...config, SMS_DEV_SHOW_OTP: String(config.SMS_DEV_SHOW_OTP) });
  assertEnabledSmsRuntime(validated);
  switch (validated.SMS_PROVIDER) {
    case "mock":
      return new MockSmsService(validated.NODE_ENV, undefined, validated.SMS_DEV_SHOW_OTP);
    case "fake":
      return new FakeSmsService(validated.NODE_ENV);
    case "disabled":
      throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  }
}
