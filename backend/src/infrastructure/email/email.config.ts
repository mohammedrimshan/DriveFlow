import { z } from "zod";

import { ErrorMessage } from "../../shared/constants/enums/index.js";

const emailOtpEnvironment = z.discriminatedUnion("EMAIL_OTP_PROVIDER", [
  z.object({ EMAIL_OTP_PROVIDER: z.literal("mock"), NODE_ENV: z.literal("development") }),
  z.object({ EMAIL_OTP_PROVIDER: z.literal("fake"), NODE_ENV: z.literal("test") }),
  z.object({
    EMAIL_OTP_PROVIDER: z.literal("smtp"),
    NODE_ENV: z.enum(["development", "production"]),
    SMTP_HOST: z.string().trim().min(1),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(465),
    SMTP_USER: z.string().min(1),
    SMTP_PASSWORD: z.string().min(1),
    SMTP_FROM: z.email(),
  }),
]);

export type EmailOtpConfig = Readonly<z.output<typeof emailOtpEnvironment>>;

export function parseEmailOtpEnvironment(input: unknown): EmailOtpConfig {
  const parsed = emailOtpEnvironment.safeParse(input);
  if (!parsed.success) throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  return Object.freeze(parsed.data);
}
