import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { z } from "zod";

import {
  normalizeTurnstileHostname, parseTurnstileEnvironment, TURNSTILE_CONFIG, type ITurnstileConfig,
} from "../../../../config/turnstile.config.js";
import { ErrorMessage } from "../../../../shared/constants/enums/index.js";
import type {
  CaptchaVerificationResult, ICaptchaVerificationService,
} from "../../domain/services/captcha-verification.service.interface.js";
import { localTurnstileReplayGuard, type ITurnstileReplayGuard } from "./turnstile-replay-guard.js";

const siteverifyResponse = z.discriminatedUnion("success", [
  z.object({
    success: z.literal(true),
    challenge_ts: z.iso.datetime({ offset: true }),
    hostname: z.string().min(1),
    action: z.string().optional(),
    cdata: z.string().optional(),
    "error-codes": z.array(z.string()).max(0).optional(),
  }),
  z.object({ success: z.literal(false), "error-codes": z.array(z.string()).min(1) }),
]);

const invalid = { verified: false, reason: "invalid" } as const;
const expired = { verified: false, reason: "expired-or-replayed" } as const;
const unavailable = { verified: false, reason: "unavailable" } as const;
type VerificationInput = Parameters<ICaptchaVerificationService["verify"]>[0];

export class TurnstileVerificationService implements ICaptchaVerificationService {
  private readonly config: ITurnstileConfig;
  private readonly replayGuard: ITurnstileReplayGuard;

  constructor(config: ITurnstileConfig, replayGuard?: ITurnstileReplayGuard, private readonly request: typeof fetch = fetch) {
    this.config = parseTurnstileEnvironment({
      NODE_ENV: config.environment,
      TURNSTILE_SECRET_KEY: config.secretKey,
      TURNSTILE_ALLOWED_HOSTNAMES: config.allowedHostnames.join(","),
      TURNSTILE_VERIFICATION_TIMEOUT_MS: config.timeoutMs,
    });
    if (this.config.environment === "production" && replayGuard?.scope !== "shared") {
      throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    }
    this.replayGuard = replayGuard ?? localTurnstileReplayGuard;
  }

  async verify({ token, action, expectedBinding, remoteIp }: VerificationInput): Promise<CaptchaVerificationResult> {
    if (process.env.NODE_ENV === "production" && this.config.environment !== "production") return unavailable;
    if (typeof token !== "string" || token.length === 0 || token.length > TURNSTILE_CONFIG.MAX_TOKEN_LENGTH ||
      /[\s\x00-\x1f\x7f]/.test(token) ||
      (this.config.environment === "production" && token === TURNSTILE_CONFIG.DUMMY_TOKEN) ||
      (action !== "student_registration_activation" && action !== "student_registration_otp") ||
      typeof expectedBinding !== "string" || expectedBinding.length > TURNSTILE_CONFIG.MAX_BINDING_LENGTH ||
      expectedBinding.length === 0 || /[^A-Za-z0-9_-]/.test(expectedBinding) ||
      (remoteIp !== undefined && !isIP(remoteIp))) return invalid;

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<CaptchaVerificationResult>((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          resolve(unavailable);
        }, this.config.timeoutMs);
      });
      const verification = this.redeem({ token, action, expectedBinding, remoteIp }, controller.signal);
      return await Promise.race([verification, timeout]);
    } catch {
      return unavailable;
    } finally {
      clearTimeout(timer);
    }
  }

  private async redeem(input: VerificationInput, signal: AbortSignal): Promise<CaptchaVerificationResult> {
    const digest = createHash("sha256").update(input.token).digest("hex");
    // Keep the claim after any result. Following a timeout, the provider may already have redeemed the token.
    const claimed = await this.replayGuard.claim(digest, new Date(Date.now() + TURNSTILE_CONFIG.TOKEN_LIFETIME_MS));
    if (signal.aborted) return unavailable;
    if (!claimed) return expired;

    const response = await this.request(TURNSTILE_CONFIG.SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: this.config.secretKey, response: input.token, remoteip: input.remoteIp,
      }),
      redirect: "error",
      signal,
    });
    if (!response.ok || signal.aborted) return unavailable;

    const body: unknown = await response.json();
    const parsed = siteverifyResponse.safeParse(body);
    if (!parsed.success || signal.aborted) return unavailable;
    const result = parsed.data;

    if (!result.success) {
      if (result["error-codes"].some((code) =>
        code === "internal-error" || code === "invalid-input-secret" || code === "missing-input-secret")) {
        return unavailable;
      }
      return result["error-codes"].includes("timeout-or-duplicate") ? expired : invalid;
    }

    const hostname = normalizeTurnstileHostname(result.hostname);
    if (hostname === null || !this.config.allowedHostnames.includes(hostname) ||
      result.action !== input.action || result.cdata !== input.expectedBinding) return invalid;

    const age = Date.now() - Date.parse(result.challenge_ts);
    if (!Number.isFinite(age) || age < 0) return invalid;
    return age >= TURNSTILE_CONFIG.TOKEN_LIFETIME_MS ? expired : { verified: true };
  }
}
