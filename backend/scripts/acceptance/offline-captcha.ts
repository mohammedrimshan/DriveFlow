import { randomBytes } from "node:crypto";
import { TURNSTILE_CONFIG } from "../../src/config/turnstile.config.js";
import { ACCEPTANCE_HOST, assertAcceptanceSettings } from "./safety.js";

type Action = "student_registration_otp" | "student_registration_activation";
interface Challenge { action: Action; binding: string; issuedAt: number }

// A local stand-in for token issuance and Siteverify only. The real adapter still
// validates action, binding, hostname, timestamps and the replay guard.
export class OfflineCaptchaTransport {
  private readonly challenges = new Map<string, Challenge>();

  constructor(private readonly secret: string) {
    assertAcceptanceSettings(process.env);
    if (!secret || secret !== process.env.TURNSTILE_SECRET_KEY) throw new Error("Acceptance CAPTCHA configuration rejected");
  }

  issue(action: Action, binding: string): string {
    assertAcceptanceSettings(process.env);
    if (!["student_registration_otp", "student_registration_activation"].includes(action) ||
      !/^[A-Za-z0-9_-]{1,255}$/.test(binding)) throw new Error("Invalid acceptance CAPTCHA request");
    const now = Date.now();
    for (const [token, challenge] of this.challenges) {
      if (now - challenge.issuedAt >= TURNSTILE_CONFIG.TOKEN_LIFETIME_MS) this.challenges.delete(token);
    }
    if (this.challenges.size >= 100) throw new Error("Acceptance CAPTCHA capacity reached");
    const token = randomBytes(32).toString("base64url");
    this.challenges.set(token, { action, binding, issuedAt: now });
    return token;
  }

  readonly request: typeof fetch = async (input, init) => {
    assertAcceptanceSettings(process.env);
    if (input !== TURNSTILE_CONFIG.SITEVERIFY_URL || init?.method !== "POST" || typeof init.body !== "string") {
      throw new Error("Unexpected acceptance provider request");
    }
    if (init.signal?.aborted) throw new Error("Acceptance provider request aborted");
    const body: unknown = JSON.parse(init.body);
    if (typeof body !== "object" || body === null || !("secret" in body) || body.secret !== this.secret ||
      !("response" in body) || typeof body.response !== "string") {
      return Response.json({ success: false, "error-codes": ["invalid-input-response"] });
    }
    const challenge = this.challenges.get(body.response);
    this.challenges.delete(body.response);
    if (!challenge || Date.now() - challenge.issuedAt >= TURNSTILE_CONFIG.TOKEN_LIFETIME_MS) {
      return Response.json({ success: false, "error-codes": ["timeout-or-duplicate"] });
    }
    return Response.json({ success: true, hostname: ACCEPTANCE_HOST, challenge_ts: new Date(challenge.issuedAt).toISOString(),
      action: challenge.action, cdata: challenge.binding });
  };
}
