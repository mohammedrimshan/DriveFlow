import "reflect-metadata";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { createApp } from "../../src/app.js";
import { env } from "../../src/config/env.config.js";
import { diContainer } from "../../src/di/container.js";
import { registerDependencies } from "../../src/di/register-dependencies.js";
import { registerStudentRegistrationDependencies } from "../../src/di/modules/students.di.js";
import { DI_TOKENS } from "../../src/di/tokens.js";
import { FakeEmailOtpService } from "../../src/infrastructure/email/email.service.js";
import { FakeSmsService } from "../../src/infrastructure/sms/fake-sms.service.js";
import { MockSmsService } from "../../src/infrastructure/sms/mock-sms.service.js";
import { TurnstileVerificationService } from "../../src/modules/students/infrastructure/services/turnstile-verification.service.js";

const settings = {
  NODE_ENV: "test",
  OTP_HASH_SECRET: "c".repeat(64),
  SMS_PROVIDER: "fake",
  EMAIL_OTP_PROVIDER: "fake",
  TURNSTILE_SECRET_KEY: "synthetic-turnstile-key",
  TURNSTILE_ALLOWED_HOSTNAMES: "localhost",
};
const drafts = env.API_PREFIX + "/students/drafts";

function baseContainer() {
  const container = diContainer.createChildContainer();
  registerDependencies(container, { NODE_ENV: "test", SMS_PROVIDER: "disabled", SMS_DEV_SHOW_OTP: "false" });
  return container;
}

describe("student registration application wiring", () => {
  it("keeps registration opt-in and resolves the existing Auth graph without provider settings", async () => {
    const container = baseContainer();
    expect(container.isRegistered(DI_TOKENS.STUDENTS.ACCESS)).toBe(false);
    expect(container.resolve(DI_TOKENS.AUTH.LOGIN_USE_CASE)).toBeDefined();
    expect(container.resolve(DI_TOKENS.AUTH.TRANSACTION_MANAGER)).toBe(container.resolve(DI_TOKENS.TRANSACTION_MANAGER));
    const app = createApp(container);
    await request(app).post(drafts).set("Origin", env.CLIENT_URL).send({}).expect(404);
    await request(app).get(env.API_PREFIX + "/auth/me").expect(401);
  });

  it("mounts the configured registration graph behind CSRF and restricted authorization", async () => {
    const container = baseContainer();
    registerStudentRegistrationDependencies(container, settings);
    expect(container.resolve(DI_TOKENS.OTP.SMS)).toBeInstanceOf(FakeSmsService);
    expect(container.resolve(DI_TOKENS.OTP.EMAIL)).toBeInstanceOf(FakeEmailOtpService);
    expect(container.resolve(DI_TOKENS.STUDENTS.CAPTCHA)).toBeInstanceOf(TurnstileVerificationService);
    const app = createApp(container);
    await request(app).post(drafts).send({}).expect(403);
    await request(app).post(drafts).set("Origin", env.CLIENT_URL).send({}).expect(400);
    await request(app).get(drafts + "/current").expect(401);
    await request(app).post(env.API_PREFIX + "/otp/resend").set("Origin", env.CLIENT_URL)
      .send({ challengeId: "a".repeat(24), revision: 1 }).expect(401);
    await request(app).get(env.API_PREFIX + "/master-data/genders").expect(401);
  });

  it("selects development mocks only when configured for development", () => {
    const container = baseContainer();
    vi.stubEnv("NODE_ENV", "development");
    try {
      registerStudentRegistrationDependencies(container, {
        ...settings, NODE_ENV: "development", SMS_PROVIDER: "mock", EMAIL_OTP_PROVIDER: "mock",
      });
      expect(container.resolve(DI_TOKENS.OTP.SMS)).toBeInstanceOf(MockSmsService);
      expect(container.resolve(DI_TOKENS.OTP.EMAIL)).not.toBeInstanceOf(FakeEmailOtpService);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("rejects missing provider configuration and refuses production registration", () => {
    const container = baseContainer();
    expect(() => registerStudentRegistrationDependencies(container, { ...settings, TURNSTILE_SECRET_KEY: "" })).toThrow();
    expect(() => registerStudentRegistrationDependencies(container, { ...settings, SMS_PROVIDER: "mock" })).toThrow();
    expect(() => registerStudentRegistrationDependencies(container, { ...settings, NODE_ENV: "production" })).toThrow();
    expect(container.isRegistered(DI_TOKENS.STUDENTS.ACCESS)).toBe(false);
  });
});
