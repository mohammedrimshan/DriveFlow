import { z } from "zod";

import { ErrorMessage } from "../../shared/constants/enums/index.js";

const smsEnvironmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]),
  SMS_PROVIDER: z.enum(["mock", "fake", "disabled"]).default("disabled"),
  SMS_DEV_SHOW_OTP: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
}).refine(({ NODE_ENV, SMS_PROVIDER, SMS_DEV_SHOW_OTP }) => {
  if (SMS_DEV_SHOW_OTP && (NODE_ENV !== "development" || SMS_PROVIDER !== "mock")) return false;
  return SMS_PROVIDER === "disabled" ||
    (NODE_ENV === "development" && SMS_PROVIDER === "mock") ||
    (NODE_ENV === "test" && SMS_PROVIDER === "fake");
});

export type SmsConfig = Readonly<z.infer<typeof smsEnvironmentSchema>>;

export function parseSmsEnvironment(input: unknown): SmsConfig {
  const parsed = smsEnvironmentSchema.safeParse(input);
  if (!parsed.success) {
    // Disabled is explicit; invalid configuration must never fall back to a simulation.
    throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  }

  return Object.freeze(parsed.data);
}

// Validate the actual runtime as well as the supplied configuration, including when
// an already-registered provider would otherwise be reused by a composition root.
export function assertEnabledSmsRuntime(config: SmsConfig): void {
  if (config.SMS_PROVIDER === "disabled" || process.env.NODE_ENV !== config.NODE_ENV ||
    (config.SMS_DEV_SHOW_OTP && (process.env.SMS_PROVIDER !== "mock" || process.env.SMS_DEV_SHOW_OTP !== "true"))) {
    throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  }
}
