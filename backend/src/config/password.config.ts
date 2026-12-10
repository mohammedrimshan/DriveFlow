import { env } from "./env.config.js";

export const PASSWORD_CONFIG = {
  SALT_ROUNDS: env.BCRYPT_SALT_ROUNDS,
  MIN_LENGTH: 8,
  MAX_BYTES: 72,
} as const;