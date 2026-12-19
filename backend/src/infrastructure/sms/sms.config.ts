import { z } from "zod";

import { ErrorMessage } from "../../shared/constants/enums/index.js";

const smsEnvironmentSchema = z.discriminatedUnion("NODE_ENV", [
  z.object({ NODE_ENV: z.literal("development"), SMS_PROVIDER: z.literal("mock") }),
  z.object({ NODE_ENV: z.literal("test"), SMS_PROVIDER: z.literal("fake") }),
]);

export type SmsConfig = Readonly<z.infer<typeof smsEnvironmentSchema>>;

export function parseSmsEnvironment(input: unknown): SmsConfig {
  const parsed = smsEnvironmentSchema.safeParse(input);
  if (!parsed.success) {
    // Phase 6C supplies no real provider. A missing or unsupported provider fails closed.
    throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  }

  return Object.freeze(parsed.data);
}
