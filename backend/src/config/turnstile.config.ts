import { isIP } from "node:net";
import { z } from "zod";

import { ErrorMessage } from "../shared/constants/enums/index.js";

const OFFICIAL_TEST_SECRET_KEYS = new Set([
  "1x0000000000000000000000000000000AA",
  "2x0000000000000000000000000000000AA",
  "3x0000000000000000000000000000000AA",
]);

export const TURNSTILE_CONFIG = {
  SITEVERIFY_URL: "https://challenges.cloudflare.com/turnstile/v0/siteverify",
  MAX_TOKEN_LENGTH: 2048,
  TOKEN_LIFETIME_MS: 300_000,
  MAX_BINDING_LENGTH: 255,
  DEFAULT_TIMEOUT_MS: 3000,
  MIN_TIMEOUT_MS: 1,
  MAX_TIMEOUT_MS: 10_000,
  LOCAL_REPLAY_LIMIT: 4096,
  DUMMY_TOKEN: "XXXX.DUMMY.TOKEN.XXXX",
} as const;

export function normalizeTurnstileHostname(value: string): string | null {
  const host = value.trim().toLowerCase();
  if (isIP(host)) return host;
  if (host.length > 253 || !host.split(".").every((label) =>
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
  return host;
}

const turnstileEnvironment = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]),
  TURNSTILE_SECRET_KEY: z.string().min(1).refine((value) => !/[^A-Za-z0-9_-]/.test(value)),
  TURNSTILE_ALLOWED_HOSTNAMES: z.string().transform((value) => value.split(",").map(normalizeTurnstileHostname))
    .pipe(z.array(z.string()).min(1)),
  TURNSTILE_VERIFICATION_TIMEOUT_MS: z.coerce.number().int()
    .min(TURNSTILE_CONFIG.MIN_TIMEOUT_MS).max(TURNSTILE_CONFIG.MAX_TIMEOUT_MS)
    .default(TURNSTILE_CONFIG.DEFAULT_TIMEOUT_MS),
});

export interface ITurnstileConfig {
  readonly environment: "development" | "test" | "production";
  readonly secretKey: string;
  readonly allowedHostnames: readonly string[];
  readonly timeoutMs: number;
}

// This parser is opt-in. Importing it does not read environment files or change Auth startup.
export function parseTurnstileEnvironment(input: unknown): ITurnstileConfig {
  const result = turnstileEnvironment.safeParse(input);
  if (!result.success) throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  const data = result.data;
  if ((data.NODE_ENV === "production" || process.env.NODE_ENV === "production") &&
    (data.NODE_ENV !== "production" || OFFICIAL_TEST_SECRET_KEYS.has(data.TURNSTILE_SECRET_KEY))) {
    throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  }
  return Object.freeze({
    environment: data.NODE_ENV,
    secretKey: data.TURNSTILE_SECRET_KEY,
    allowedHostnames: Object.freeze([...new Set(data.TURNSTILE_ALLOWED_HOSTNAMES)]),
    timeoutMs: data.TURNSTILE_VERIFICATION_TIMEOUT_MS,
  });
}
