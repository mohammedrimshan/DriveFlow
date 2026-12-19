import { z } from "zod";

import { ErrorMessage } from "../shared/constants/enums/index.js";

export const otpHashSecretSchema = z.string().length(64).regex(/^[a-fA-F0-9]{64}$/);

const otpEnvironmentSchema = z.object({
  OTP_HASH_SECRET: otpHashSecretSchema,
  JWT_ACCESS_SECRET: z.string().optional(),
  JWT_REFRESH_SECRET: z.string().optional(),
}).refine(({ OTP_HASH_SECRET, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET }) => {
  const otpSecret = OTP_HASH_SECRET.toLowerCase();
  return [JWT_ACCESS_SECRET, JWT_REFRESH_SECRET].every(
    (secret) => secret === undefined || secret.toLowerCase() !== otpSecret,
  );
});

export interface IOtpEnvironmentConfig {
  readonly hashSecret: string;
}

// Invoke only when enabling OTP. Auth startup does not depend on this configuration.
export function parseOtpEnvironment(input: unknown): IOtpEnvironmentConfig {
  const parsed = otpEnvironmentSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(ErrorMessage.INVALID_REQUEST);
  }

  return Object.freeze({ hashSecret: parsed.data.OTP_HASH_SECRET });
}
