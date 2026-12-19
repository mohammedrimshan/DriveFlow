import { afterEach, describe, expect, it, vi } from "vitest";

import { parseTurnstileEnvironment, TURNSTILE_CONFIG } from "../../../src/config/turnstile.config.js";
import type { ITurnstileReplayGuard } from "../../../src/modules/students/infrastructure/services/turnstile-replay-guard.js";
import { TurnstileVerificationService } from "../../../src/modules/students/infrastructure/services/turnstile-verification.service.js";

const env = {
  NODE_ENV: "test",
  TURNSTILE_SECRET_KEY: "synthetic-secret",
  TURNSTILE_ALLOWED_HOSTNAMES: "driveflow.example, localhost",
  TURNSTILE_VERIFICATION_TIMEOUT_MS: 100,
};
const input = {
  action: "student_registration_activation",
  expectedBinding: "opaque-draft-binding_1",
  token: "widget-test-token",
} as const;
const invalid = { verified: false, reason: "invalid" };
const expired = { verified: false, reason: "expired-or-replayed" };
const unavailable = { verified: false, reason: "unavailable" };

function successResponse(overrides: Record<string, unknown> = {}) {
  return Response.json({
    success: true,
    action: input.action,
    cdata: input.expectedBinding,
    hostname: "driveflow.example",
    challenge_ts: new Date().toISOString(),
    "error-codes": [],
    ...overrides,
  });
}

function fixture() {
  const claimed = new Set<string>();
  const guard: ITurnstileReplayGuard = {
    scope: "shared",
    async claim(digest) {
      if (claimed.has(digest)) return false;
      claimed.add(digest);
      return true;
    },
  };
  const request = vi.fn<typeof fetch>();
  const config = parseTurnstileEnvironment(env);
  return { service: new TurnstileVerificationService(config, guard, request), request, guard, config };
}

afterEach(() => vi.useRealTimers());

describe("Turnstile verification", () => {
  it("redeems a valid token with the optional IP and checks the widget attributes", async () => {
    const { service, request } = fixture();
    request.mockResolvedValue(successResponse());
    await expect(service.verify({ ...input, remoteIp: "192.0.2.10" })).resolves.toEqual({ verified: true });
    expect(request).toHaveBeenCalledExactlyOnceWith(TURNSTILE_CONFIG.SITEVERIFY_URL, expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: input.token, remoteip: "192.0.2.10" }),
      redirect: "error",
    }));
  });

  it("rejects malformed tokens and bindings without contacting Siteverify", async () => {
    const { service, request } = fixture();
    await expect(service.verify({ ...input, token: "a".repeat(2049) })).resolves.toEqual(invalid);
    await expect(service.verify({ ...input, expectedBinding: "binding\n" })).resolves.toEqual(invalid);
    expect(request).not.toHaveBeenCalled();
  });

  it.each([
    ["invalid-input-response", invalid],
    ["timeout-or-duplicate", expired],
    ["internal-error", unavailable],
  ])("handles provider error %s", async (code, expected) => {
    const { service, request } = fixture();
    request.mockResolvedValue(Response.json({ success: false, "error-codes": [code] }));
    await expect(service.verify(input)).resolves.toEqual(expected);
  });

  it.each([
    ["action", "student_registration_otp"],
    ["cdata", "another-registration"],
    ["hostname", "driveflow.example.other.example"],
    ["cdata", undefined],
  ])("rejects unexpected widget attribute %s (%s)", async (attribute, value) => {
    const { service, request } = fixture();
    request.mockResolvedValue(successResponse({ [attribute]: value }));
    await expect(service.verify(input)).resolves.toEqual(invalid);
  });

  it("rejects a stale challenge timestamp even when Siteverify reports success", async () => {
    const { service, request } = fixture();
    request.mockResolvedValue(successResponse({
      challenge_ts: new Date(Date.now() - TURNSTILE_CONFIG.TOKEN_LIFETIME_MS).toISOString(),
    }));
    await expect(service.verify(input)).resolves.toEqual(expired);
  });

  it("bounds the request, aborts it and denies a later retry with the same token", async () => {
    vi.useFakeTimers();
    const { service, request } = fixture();
    request.mockImplementation(() => new Promise(() => {}));
    const pending = service.verify(input);
    const outcome = expect(pending).resolves.toEqual(unavailable);
    await vi.advanceTimersByTimeAsync(env.TURNSTILE_VERIFICATION_TIMEOUT_MS);
    await outcome;
    expect(request.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    await expect(service.verify(input)).resolves.toEqual(expired);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("handles network failures", async () => {
    const { service, request } = fixture();
    request.mockRejectedValue(new TypeError("Network unavailable"));
    await expect(service.verify(input)).resolves.toEqual(unavailable);
  });

  it.each([() => new Response("bad gateway", { status: 502 }),
    () => new Response("malformed JSON"), () => Response.json({ success: true })])(
    "fails closed on an unusable provider response", async (response) => {
      const { service, request } = fixture();
      request.mockResolvedValue(response());
      await expect(service.verify(input)).resolves.toEqual(unavailable);
    },
  );

  it("allows only one independent activation across adapters sharing the replay guard", async () => {
    const { service, request, guard, config } = fixture();
    const otherService = new TurnstileVerificationService(config, guard, request);
    request.mockImplementation(async () => successResponse());
    await expect(Promise.all([service.verify(input), otherService.verify(input)])).resolves.toEqual([
      { verified: true }, expired,
    ]);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("fails closed if the replay reservation is unavailable", async () => {
    const { request, config } = fixture();
    const guard: ITurnstileReplayGuard = {
      scope: "shared",
      async claim() { throw new Error("Reservation unavailable"); },
    };
    const service = new TurnstileVerificationService(config, guard, request);
    await expect(service.verify(input)).resolves.toEqual(unavailable);
    expect(request).not.toHaveBeenCalled();
  });
});

describe("Turnstile configuration", () => {
  it.each([
    "1x0000000000000000000000000000000AA",
    "2x0000000000000000000000000000000AA",
    "3x0000000000000000000000000000000AA",
  ])("accepts an official test secret offline and rejects it in production", (secret) => {
    const settings = { ...env, TURNSTILE_SECRET_KEY: secret };
    expect(parseTurnstileEnvironment(settings).environment).toBe("test");
    expect(() => parseTurnstileEnvironment({ ...settings, NODE_ENV: "production" })).toThrow();
  });

  it.each([
    { TURNSTILE_SECRET_KEY: "" },
    { TURNSTILE_ALLOWED_HOSTNAMES: "*.example" },
    { TURNSTILE_VERIFICATION_TIMEOUT_MS: 10_001 },
  ])("rejects invalid production configuration", (override) => {
    expect(() => parseTurnstileEnvironment({ ...env, NODE_ENV: "production", ...override })).toThrow();
  });

  it("requires a shared replay guard in production", () => {
    const config = parseTurnstileEnvironment({ ...env, NODE_ENV: "production" });
    expect(() => new TurnstileVerificationService(config)).toThrow();
  });
});
