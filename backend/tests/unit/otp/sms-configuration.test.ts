import "reflect-metadata";
import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "../../../src/config/env.config.js";
import { diContainer } from "../../../src/di/container.js";
import { registerOtpDependencies } from "../../../src/di/modules/otp.di.js";
import { registerStudentRegistrationDependencies } from "../../../src/di/modules/students.di.js";
import { registerDependencies } from "../../../src/di/register-dependencies.js";
import { DI_TOKENS } from "../../../src/di/tokens.js";
import { MongoTransactionManager } from "../../../src/infrastructure/database/mongodb/mongo-transaction-manager.js";
import { FakeSmsService } from "../../../src/infrastructure/sms/fake-sms.service.js";
import { MockSmsService } from "../../../src/infrastructure/sms/mock-sms.service.js";
import { parseSmsEnvironment } from "../../../src/infrastructure/sms/sms.config.js";
import { createSmsService } from "../../../src/infrastructure/sms/sms.service.js";
import type { ISmsService } from "../../../src/modules/otp/domain/services/sms.service.interface.js";
import { ErrorMessage, OtpPurpose } from "../../../src/shared/constants/enums/index.js";

const fakeSettings = {
  NODE_ENV: "test", SMS_PROVIDER: "fake", SMS_DEV_SHOW_OTP: "false", EMAIL_OTP_PROVIDER: "fake",
  OTP_HASH_SECRET: "ab".repeat(32), // Synthetic test-only key.
  TURNSTILE_SECRET_KEY: "synthetic-turnstile-key", TURNSTILE_ALLOWED_HOSTNAMES: "localhost",
};
const disabledSettings = { NODE_ENV: "test", SMS_PROVIDER: "disabled", SMS_DEV_SHOW_OTP: "false" };
const message = { destination: "+919876543210", purpose: OtpPurpose.STUDENT_REGISTRATION, otp: "123456" };

function testRuntime() {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("SMS_PROVIDER", "disabled");
  vi.stubEnv("SMS_DEV_SHOW_OTP", "false");
}

afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("strict SMS configuration and factory", () => {
  it("defaults development display to false and parses explicit true and false strictly", () => {
    const input = { NODE_ENV: "development", SMS_PROVIDER: "mock" };
    expect(parseSmsEnvironment(input)).toEqual({ ...input, SMS_DEV_SHOW_OTP: false });
    expect(parseSmsEnvironment({ ...input, SMS_DEV_SHOW_OTP: "false" }).SMS_DEV_SHOW_OTP).toBe(false);
    expect(parseSmsEnvironment({ ...input, SMS_DEV_SHOW_OTP: "true" }).SMS_DEV_SHOW_OTP).toBe(true);
    expect(Object.isFrozen(parseSmsEnvironment(input))).toBe(true);
  });

  it.each(["TRUE", "False", "0", "1", "yes", "", " true ", true, false, null])("rejects unsupported display value %j", (value) => {
    expect(() => parseSmsEnvironment({ NODE_ENV: "development", SMS_PROVIDER: "mock", SMS_DEV_SHOW_OTP: value }))
      .toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  });

  it.each(["development", "test", "production"])("supports an intentionally disabled or absent provider in %s", (runtime) => {
    const expected = { NODE_ENV: runtime, SMS_PROVIDER: "disabled", SMS_DEV_SHOW_OTP: false };
    expect(parseSmsEnvironment({ NODE_ENV: runtime })).toEqual(expected);
    const config = parseSmsEnvironment({ NODE_ENV: runtime, SMS_PROVIDER: "disabled", SMS_DEV_SHOW_OTP: "false" });
    expect(config).toEqual(expected);
    vi.stubEnv("NODE_ENV", runtime);
    expect(() => createSmsService(config)).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  });

  it.each([
    { NODE_ENV: "production", SMS_PROVIDER: "mock" },
    { NODE_ENV: "production", SMS_PROVIDER: "fake" },
    { NODE_ENV: "production", SMS_PROVIDER: "2factor" },
    { NODE_ENV: "production", SMS_PROVIDER: "disabled", SMS_DEV_SHOW_OTP: "true" },
    { NODE_ENV: "test", SMS_PROVIDER: "fake", SMS_DEV_SHOW_OTP: "true" },
    { NODE_ENV: "test", SMS_PROVIDER: "mock" },
    { NODE_ENV: "development", SMS_PROVIDER: "fake" },
    { NODE_ENV: "development", SMS_PROVIDER: "disabled", SMS_DEV_SHOW_OTP: "true" },
    { NODE_ENV: "development", SMS_DEV_SHOW_OTP: "true" },
    { NODE_ENV: "development", SMS_PROVIDER: "" },
    { NODE_ENV: "development", SMS_PROVIDER: "unknown" },
    { NODE_ENV: "staging", SMS_PROVIDER: "mock" },
    { SMS_PROVIDER: "mock" },
    { SMS_PROVIDER: "disabled" },
  ])("rejects invalid explicit provider configuration %j", (settings) => {
    expect(() => parseSmsEnvironment(settings)).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  });

  it("selects only the configured development and test providers", () => {
    vi.stubEnv("NODE_ENV", "development");
    const development = parseSmsEnvironment({ NODE_ENV: "development", SMS_PROVIDER: "mock" });
    expect(createSmsService(development)).toBeInstanceOf(MockSmsService);
    vi.stubEnv("NODE_ENV", "test");
    const test = parseSmsEnvironment(fakeSettings);
    expect(test.SMS_DEV_SHOW_OTP).toBe(false);
    expect(createSmsService(test)).toBeInstanceOf(FakeSmsService);
  });

  it.each(["production", "test", undefined])("does not construct a mock in mismatched actual runtime %s", (runtime) => {
    vi.stubEnv("NODE_ENV", runtime);
    const config = parseSmsEnvironment({ NODE_ENV: "development", SMS_PROVIDER: "mock" });
    expect(() => createSmsService(config)).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  });

  it("requires the real explicit display settings even when supplied configuration enables it", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SMS_PROVIDER", "mock");
    vi.stubEnv("SMS_DEV_SHOW_OTP", "false");
    const config = parseSmsEnvironment({ NODE_ENV: "development", SMS_PROVIDER: "mock", SMS_DEV_SHOW_OTP: "true" });
    expect(() => createSmsService(config)).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    vi.stubEnv("SMS_DEV_SHOW_OTP", "true");
    expect(createSmsService(config)).toBeInstanceOf(MockSmsService);
  });
});

function newContainer() { return diContainer.createChildContainer(); }

describe("independent OTP dependency registration", () => {
  it("keeps intentionally disabled SMS independent of Auth and Master Data", () => {
    testRuntime();
    expect(env.STUDENT_SELF_REGISTRATION_ENABLED).toBe(false);
    const container = newContainer();
    registerDependencies(container, disabledSettings);
    expect(container.resolve(DI_TOKENS.AUTH.LOGIN_USE_CASE)).toBeDefined();
    expect(container.resolve(DI_TOKENS.MASTER_DATA.MASTER_DATA_REPOSITORY)).toBeDefined();
    expect(container.isRegistered(DI_TOKENS.STUDENTS.ACCESS, false)).toBe(false);
    for (const token of Object.values(DI_TOKENS.OTP)) expect(container.isRegistered(token, true)).toBe(false);
    expect(() => container.resolve(DI_TOKENS.OTP.SMS)).toThrow();
  });

  it("preserves unrelated dependency registration with intentionally disabled production SMS", () => {
    vi.stubEnv("NODE_ENV", "production");
    const container = newContainer();
    registerDependencies(container, { NODE_ENV: "production", SMS_PROVIDER: "disabled" });
    expect(container.resolve(DI_TOKENS.AUTH.LOGIN_USE_CASE)).toBeDefined();
    expect(container.resolve(DI_TOKENS.MASTER_DATA.LOCATION_REPOSITORY)).toBeDefined();
    expect(container.isRegistered(DI_TOKENS.OTP.SMS, true)).toBe(false);
  });

  it.each(["mock", "not-a-provider", "2factor"])("rejects invalid explicit provider %s even with student registration disabled", (provider) => {
    testRuntime();
    expect(env.STUDENT_SELF_REGISTRATION_ENABLED).toBe(false);
    const container = newContainer();
    expect(() => registerDependencies(container, { NODE_ENV: "test", SMS_PROVIDER: provider })).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(container.isRegistered(DI_TOKENS.OTP.SMS, false)).toBe(false);
    expect(container.isRegistered(DI_TOKENS.TRANSACTION_MANAGER, false)).toBe(false);
  });

  it("rejects explicit display opt-in even when both SMS and registration are disabled", () => {
    testRuntime();
    const container = newContainer();
    expect(() => registerDependencies(container, { ...disabledSettings, SMS_DEV_SHOW_OTP: "true" }))
      .toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(container.isRegistered(DI_TOKENS.TRANSACTION_MANAGER, false)).toBe(false);
    expect(container.isRegistered(DI_TOKENS.OTP.SMS, false)).toBe(false);
  });

  it("fails closed when explicit OTP configuration is incomplete", () => {
    testRuntime();
    const container = newContainer();
    expect(() => registerDependencies(container, { NODE_ENV: "test", SMS_PROVIDER: "fake" })).toThrow();
    for (const token of Object.values(DI_TOKENS.OTP)) expect(container.isRegistered(token, false)).toBe(false);
    expect(() => registerDependencies(container, fakeSettings)).not.toThrow();
    expect(container.resolve(DI_TOKENS.OTP.SMS)).toBeInstanceOf(FakeSmsService);
  });

  it("registers the complete OTP graph independently of the student feature flag", async () => {
    testRuntime();
    expect(env.STUDENT_SELF_REGISTRATION_ENABLED).toBe(false);
    const container = newContainer();
    registerDependencies(container, fakeSettings);
    for (const token of Object.values(DI_TOKENS.OTP)) expect(container.isRegistered(token, false)).toBe(true);
    expect(container.isRegistered(DI_TOKENS.STUDENTS.ACCESS, false)).toBe(false);
    const sms = container.resolve<ISmsService>(DI_TOKENS.OTP.SMS);
    expect(sms).toBeInstanceOf(FakeSmsService);
    await expect(sms.sendOtp(message)).resolves.toEqual({ outcome: "accepted", providerMessageId: "fake-1" });
    expect(container.resolve(DI_TOKENS.AUTH.TRANSACTION_MANAGER)).toBe(container.resolve(DI_TOKENS.TRANSACTION_MANAGER));
  });

  it("reuses the complete graph for equivalent composition-root and module registration", () => {
    testRuntime();
    const container = newContainer();
    registerDependencies(container, fakeSettings);
    const instances = Object.values(DI_TOKENS.OTP).map((token) => [token, container.resolve(token)] as const);
    registerDependencies(container, { ...fakeSettings, OTP_HASH_SECRET: fakeSettings.OTP_HASH_SECRET.toUpperCase() });
    registerOtpDependencies(container, fakeSettings);
    for (const [token, instance] of instances) {
      expect(container.resolve(token)).toBe(instance);
      expect(container.resolveAll(token)).toHaveLength(1);
    }
  });

  it("rejects conflicting registration without replacing the existing provider or OTP graph", () => {
    testRuntime();
    const container = newContainer();
    registerDependencies(container, fakeSettings);
    const instances = Object.values(DI_TOKENS.OTP).map((token) => [token, container.resolve(token)] as const);
    expect(() => registerDependencies(container, { ...fakeSettings, OTP_HASH_SECRET: "cd".repeat(32) })).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(() => registerDependencies(container, disabledSettings)).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(() => registerOtpDependencies(container, { ...fakeSettings, EMAIL_OTP_PROVIDER: "mock" })).toThrow();
    for (const [token, instance] of instances) {
      expect(container.resolve(token)).toBe(instance);
      expect(container.resolveAll(token)).toHaveLength(1);
    }
  });

  it("protects an explicitly initialized module graph from conflicting root registration", () => {
    testRuntime();
    const container = newContainer();
    const transactionManager = new MongoTransactionManager();
    container.registerInstance(DI_TOKENS.TRANSACTION_MANAGER, transactionManager);
    registerOtpDependencies(container, fakeSettings);
    const issuer = container.resolve(DI_TOKENS.OTP.ISSUER);
    const provider = container.resolve(DI_TOKENS.OTP.SMS);
    expect(() => registerDependencies(container, { ...fakeSettings, OTP_HASH_SECRET: "cd".repeat(32) })).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(container.resolve(DI_TOKENS.TRANSACTION_MANAGER)).toBe(transactionManager);
    expect(container.resolve(DI_TOKENS.OTP.ISSUER)).toBe(issuer);
    expect(container.resolve(DI_TOKENS.OTP.SMS)).toBe(provider);
    expect(container.isRegistered(DI_TOKENS.AUTH.LOGIN_USE_CASE, false)).toBe(false);
    registerDependencies(container, fakeSettings);
    expect(container.resolve(DI_TOKENS.OTP.ISSUER)).toBe(issuer);
    expect(container.resolve(DI_TOKENS.TRANSACTION_MANAGER)).toBe(transactionManager);
  });

  it("rejects a partial pre-existing OTP graph without competing registration", () => {
    testRuntime();
    const container = newContainer();
    container.registerInstance(DI_TOKENS.TRANSACTION_MANAGER, new MongoTransactionManager());
    const provider = new FakeSmsService("test");
    container.registerInstance(DI_TOKENS.OTP.SMS, provider);
    expect(() => registerOtpDependencies(container, fakeSettings)).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(() => registerDependencies(container, fakeSettings)).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(container.resolve(DI_TOKENS.OTP.SMS)).toBe(provider);
    expect(container.resolveAll(DI_TOKENS.OTP.SMS)).toHaveLength(1);
    expect(container.isRegistered(DI_TOKENS.OTP.ISSUER, false)).toBe(false);
  });

  it("detects token replacement in an initialized graph and refuses silent reuse", () => {
    testRuntime();
    const container = newContainer();
    registerDependencies(container, fakeSettings);
    const issuer = container.resolve(DI_TOKENS.OTP.ISSUER);
    const other = new FakeSmsService("test");
    container.registerInstance(DI_TOKENS.OTP.SMS, other);
    expect(() => registerOtpDependencies(container, fakeSettings)).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(container.resolve(DI_TOKENS.OTP.ISSUER)).toBe(issuer);
  });

  it("installs isolated providers in independent containers", async () => {
    testRuntime();
    const first = newContainer();
    const second = newContainer();
    registerDependencies(first, fakeSettings);
    registerDependencies(second, fakeSettings);
    const firstSms = first.resolve<FakeSmsService>(DI_TOKENS.OTP.SMS);
    const secondSms = second.resolve<FakeSmsService>(DI_TOKENS.OTP.SMS);
    expect(firstSms).not.toBe(secondSms);
    await firstSms.sendOtp(message);
    expect(firstSms.sentMessages).toEqual([message]);
    expect(secondSms.sentMessages).toEqual([]);
    expect(first.resolve(DI_TOKENS.OTP.ISSUER)).not.toBe(second.resolve(DI_TOKENS.OTP.ISSUER));
  });

  it("rejects disabled child composition if it would inherit an active SMS graph", () => {
    testRuntime();
    const parent = newContainer();
    registerDependencies(parent, fakeSettings);
    const child = parent.createChildContainer();
    expect(() => registerDependencies(child, disabledSettings)).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(child.isRegistered(DI_TOKENS.OTP.SMS, false)).toBe(false);
    registerDependencies(child, fakeSettings);
    expect(child.resolve(DI_TOKENS.OTP.SMS)).not.toBe(parent.resolve(DI_TOKENS.OTP.SMS));
  });

  it("rejects reuse of registered test providers after an actual runtime change", () => {
    testRuntime();
    const container = newContainer();
    registerDependencies(container, fakeSettings);
    const provider = container.resolve(DI_TOKENS.OTP.SMS);
    vi.stubEnv("NODE_ENV", "production");
    expect(() => registerOtpDependencies(container, fakeSettings)).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(container.resolve(DI_TOKENS.OTP.SMS)).toBe(provider);
  });

  it("reuses the existing OTP graph when student dependencies are explicitly enabled", () => {
    testRuntime();
    const container = newContainer();
    registerDependencies(container, fakeSettings);
    const sms = container.resolve(DI_TOKENS.OTP.SMS);
    const issuer = container.resolve(DI_TOKENS.OTP.ISSUER);
    registerStudentRegistrationDependencies(container, fakeSettings);
    expect(container.resolve(DI_TOKENS.OTP.SMS)).toBe(sms);
    expect(container.resolve(DI_TOKENS.OTP.ISSUER)).toBe(issuer);
    expect(container.resolveAll(DI_TOKENS.OTP.SMS)).toHaveLength(1);
    expect(container.isRegistered(DI_TOKENS.STUDENTS.ACCESS, false)).toBe(true);
  });

  it("fails closed when student dependencies are requested with disabled SMS", () => {
    testRuntime();
    const container = newContainer();
    registerDependencies(container, disabledSettings);
    expect(() => registerStudentRegistrationDependencies(container, { ...fakeSettings, SMS_PROVIDER: "disabled" })).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(container.isRegistered(DI_TOKENS.STUDENTS.ACCESS, false)).toBe(false);
    expect(container.isRegistered(DI_TOKENS.OTP.SMS, false)).toBe(false);
    expect(container.resolve(DI_TOKENS.AUTH.LOGIN_USE_CASE)).toBeDefined();
  });
});
