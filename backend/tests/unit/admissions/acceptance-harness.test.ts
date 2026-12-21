import { afterEach, describe, expect, it, vi } from "vitest";
import { mongo } from "mongoose";
import { ACCEPTANCE_URI, assertAcceptanceDatabase, assertAcceptanceSettings, assertEmptyBootstrap } from "../../../scripts/acceptance/safety.js";
import { OfflineCaptchaTransport } from "../../../scripts/acceptance/offline-captcha.js";
import { TurnstileVerificationService } from "../../../src/modules/students/infrastructure/services/turnstile-verification.service.js";
import { registerStudentRegistrationDependencies } from "../../../src/di/modules/students.di.js";
import { diContainer } from "../../../src/di/container.js";
import { bootstrapAcceptance } from "../../../scripts/acceptance/bootstrap.js";

const settings = { NODE_ENV: "test", MONGODB_URI: ACCEPTANCE_URI, PORT: "5001", DRIVEFLOW_ACCEPTANCE_HOST: "127.0.0.1",
  DRIVEFLOW_ACCEPTANCE_AUTHORIZED: "yes", API_PREFIX: "/api/v1", CLIENT_URL: "http://127.0.0.1:5174",
  SMS_PROVIDER: "fake", SMS_DEV_SHOW_OTP: "false", EMAIL_OTP_PROVIDER: "fake", RECEIPT_STORAGE_PROVIDER: "fake",
  COURSE_PACKAGES_ENABLED: "true", STUDENT_MOBILE_REGISTRATION_ENABLED: "true", ADMISSION_PAYMENTS_ENABLED: "true",
  STUDENT_SELF_REGISTRATION_ENABLED: "false", TURNSTILE_ALLOWED_HOSTNAMES: "127.0.0.1", TURNSTILE_SECRET_KEY: "acceptance-test-only" };

afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("acceptance runtime isolation", () => {
  it("accepts only the explicit isolated configuration", () => expect(() => assertAcceptanceSettings(settings)).not.toThrow());
  it.each([
    ["NODE_ENV", "development"], ["NODE_ENV", "production"], ["MONGODB_URI", ACCEPTANCE_URI.replace("driveflow_acceptance", "driveflow_test")],
    ["MONGODB_URI", ACCEPTANCE_URI.replace("driveflow_acceptance", "driveflow")], ["MONGODB_URI", ACCEPTANCE_URI.replace("127.0.0.1", "localhost")],
    ["MONGODB_URI", ACCEPTANCE_URI.replace("directConnection=true", "directConnection=false")], ["MONGODB_URI", ACCEPTANCE_URI.replace("rs0", "rs1")],
    ["DRIVEFLOW_ACCEPTANCE_HOST", "0.0.0.0"], ["PORT", "5000"], ["DRIVEFLOW_ACCEPTANCE_AUTHORIZED", ""],
    ["SMS_PROVIDER", "mock"], ["EMAIL_OTP_PROVIDER", "smtp"], ["RECEIPT_STORAGE_PROVIDER", "cloudinary"], ["SMS_DEV_SHOW_OTP", "true"],
    ["STUDENT_SELF_REGISTRATION_ENABLED", "true"], ["ADMISSION_PAYMENTS_ENABLED", "false"],
  ])("rejects an unsafe %s value", (key, value) => expect(() => assertAcceptanceSettings({ ...settings, [key]: value })).toThrow());

  it("rejects a connected wrong database before issuing a topology command", async () => {
    const client = new mongo.MongoClient(ACCEPTANCE_URI);
    const db = client.db("driveflow_test");
    const command = vi.spyOn(db, "command");
    await expect(assertAcceptanceDatabase(db, "127.0.0.1", 27017)).rejects.toThrow();
    expect(command).not.toHaveBeenCalled();
    await client.close();
  });
  it("requires the actual replica set writable primary", async () => {
    const client = new mongo.MongoClient(ACCEPTANCE_URI);
    const db = client.db();
    const command = vi.spyOn(db, "command").mockResolvedValue({ setName: "rs0", isWritablePrimary: false, logicalSessionTimeoutMinutes: 30, maxWireVersion: 21 });
    await expect(assertAcceptanceDatabase(db, "127.0.0.1", 27017)).rejects.toThrow();
    command.mockResolvedValue({ setName: "rs0", isWritablePrimary: true, logicalSessionTimeoutMinutes: 30, maxWireVersion: 21 });
    await expect(assertAcceptanceDatabase(db, "127.0.0.1", 27017)).resolves.toBeUndefined();
    await client.close();
  });
  it("rejects an existing bootstrap catalog without writing or dropping anything", async () => {
    const client = new mongo.MongoClient(ACCEPTANCE_URI);
    const db = client.db();
    const cursor = db.listCollections({}, { nameOnly: true });
    vi.spyOn(cursor, "toArray").mockResolvedValue([{ name: "users", type: "collection" }]);
    vi.spyOn(db, "listCollections").mockReturnValue(cursor);
    const create = vi.spyOn(db, "createCollection");
    const drop = vi.spyOn(db, "dropDatabase");
    await expect(assertEmptyBootstrap(db)).rejects.toThrow("existing state preserved");
    expect(create).not.toHaveBeenCalled(); expect(drop).not.toHaveBeenCalled();
    await client.close();
  });
  it("rejects acceptance transport injection in the normal automated test configuration", () => {
    const child = diContainer.createChildContainer();
    expect(() => registerStudentRegistrationDependencies(child, process.env, true, vi.fn())).toThrow("not authorized");
  });
  it("rejects initialization without separate bootstrap authorization", async () => {
    for (const [key, value] of Object.entries(settings)) vi.stubEnv(key, value);
    vi.stubEnv("DRIVEFLOW_ACCEPTANCE_BOOTSTRAP", "no");
    await expect(bootstrapAcceptance()).rejects.toThrow("Explicit acceptance bootstrap authorization required");
  });
});

describe("offline Siteverify through the real adapter", () => {
  function fixture() {
    for (const [key, value] of Object.entries(settings)) vi.stubEnv(key, value);
    const transport = new OfflineCaptchaTransport(settings.TURNSTILE_SECRET_KEY);
    const service = new TurnstileVerificationService({ environment: "test", secretKey: settings.TURNSTILE_SECRET_KEY,
      allowedHostnames: ["127.0.0.1"], timeoutMs: 1000 }, undefined, transport.request);
    return { transport, service };
  }
  it("redeems only an issued matching token and rejects replay", async () => {
    const { transport, service } = fixture();
    const action = "student_registration_otp" as const;
    const token = transport.issue(action, "binding");
    const input = { token, action, expectedBinding: "binding" };
    expect(await service.verify(input)).toEqual({ verified: true });
    expect(await service.verify(input)).toMatchObject({ verified: false });
  });
  it.each(["binding", "action", "hostname"])("rejects incorrect %s via real adapter", async (mismatch) => {
    const { transport, service } = fixture();
    const token = transport.issue("student_registration_otp", "binding");
    const verifier = mismatch === "hostname" ? new TurnstileVerificationService({ environment: "test", secretKey: settings.TURNSTILE_SECRET_KEY,
      allowedHostnames: ["localhost"], timeoutMs: 1000 }, undefined, transport.request) : service;
    expect(await verifier.verify({ token, action: mismatch === "action" ? "student_registration_activation" : "student_registration_otp",
      expectedBinding: mismatch === "binding" ? "different" : "binding" })).toMatchObject({ verified: false });
  });
  it("rejects unknown and expired tokens", async () => {
    const { transport, service } = fixture();
    const action = "student_registration_otp" as const;
    const token = transport.issue(action, "binding");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 300001);
    expect(await service.verify({ token, action, expectedBinding: "binding" })).toMatchObject({ verified: false });
    expect(await service.verify({ token: "unknown", action, expectedBinding: "binding" })).toMatchObject({ verified: false });
  });
  it("refuses unexpected provider destinations", async () => {
    const { transport } = fixture();
    await expect(transport.request("https://example.invalid", { method: "POST", body: "{}" })).rejects.toThrow();
  });
});
