import "../../setup/integration-setup.js";

import { createHash, randomUUID } from "node:crypto";
import mongoose, { Types } from "mongoose";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { OTP_CONFIG, REVISED_OTP_VERSIONS } from "../../../src/config/otp.config.js";
import { getMongoSession } from "../../../src/infrastructure/database/mongodb/mongo-transaction-context.js";
import { MongoTransactionManager } from "../../../src/infrastructure/database/mongodb/mongo-transaction-manager.js";
import type { IRevisedOtpDeliveryDTO } from "../../../src/modules/otp/application/dto/otp.dto.js";
import type { RevisedOtpAuthorization, ResolveRevisedOtpAuthorization } from "../../../src/modules/otp/application/services/otp-authorization.js";
import { OtpIssuer } from "../../../src/modules/otp/application/services/otp-issuer.js";
import { OtpProofConsumptionService } from "../../../src/modules/otp/application/services/otp-proof-consumption.service.js";
import { OtpRateLimits } from "../../../src/modules/otp/application/services/otp-rate-limits.js";
import { VerifyOtpUseCase } from "../../../src/modules/otp/application/use-cases/verify-otp.use-case.js";
import { GenerateOtpUseCase } from "../../../src/modules/otp/application/use-cases/generate-otp.use-case.js";
import { ResendOtpUseCase } from "../../../src/modules/otp/application/use-cases/resend-otp.use-case.js";
import type { IOtpIssueHistoryEntry } from "../../../src/modules/otp/domain/entities/otp-challenge.entity.js";
import type { ISmsDeliveryResult, ISmsOtpMessage } from "../../../src/modules/otp/domain/services/sms.service.interface.js";
import { OtpChallengeModel } from "../../../src/modules/otp/infrastructure/models/otp-challenge.model.js";
import { OtpRateLimitModel } from "../../../src/modules/otp/infrastructure/models/otp-rate-limit.model.js";
import { OtpChallengeRepository } from "../../../src/modules/otp/infrastructure/repositories/otp-challenge.repository.js";
import { OtpRateLimitRepository } from "../../../src/modules/otp/infrastructure/repositories/otp-rate-limit.repository.js";
import { NodeOtpSecurityService } from "../../../src/modules/otp/infrastructure/services/node-otp-security.service.js";
import { ErrorCode, OtpChannel, OtpPurpose, OtpRateLimitScope, OtpRateLimitType, OtpStatus, OtpSubjectType } from "../../../src/shared/constants/enums/index.js";
import type { ITransactionContext } from "../../../src/shared/interfaces/transaction-context.interface.js";
import type { ITransactionManager } from "../../../src/shared/interfaces/transaction-manager.interface.js";
import { assertTestDatabase } from "../../setup/test-database.js";

const transactions = new MongoTransactionManager();
const repository = new OtpChallengeRepository();
const buckets = new OtpRateLimitRepository();
const security = new NodeOtpSecurityService("ab".repeat(32));
const limits = new OtpRateLimits(buckets, security);
const verify = new VerifyOtpUseCase(repository, limits, security, transactions, repository);
const proofs = new OtpProofConsumptionService(repository, security, repository);
const accepted = { outcome: "accepted", providerMessageId: "synthetic-provider-message" } as const;
const uncertain = { channel: OtpChannel.SMS, delivery: "uncertain" } as const;
const phone = "+919876543210";
const after = (now: Date, ms: number) => new Date(now.getTime() + ms);
const sha = (value: string) => createHash("sha256").update(value).digest("hex");

function advance(ms: number) { vi.setSystemTime(after(new Date(), ms)); }

// Reuse the isolated synthetic authorization collection from the verification integration
// suite. This test-only fence is never registered in production DI or exposed by a route.
interface TestParent {
  _id: Types.ObjectId;
  authorization: RevisedOtpAuthorization;
  revoked: boolean;
  fence: number;
  protectedWrites: number;
}

function parents() {
  assertTestDatabase();
  return mongoose.connection.db!.collection<TestParent>("otp_verification_test_parents");
}

beforeAll(async () => {
  assertTestDatabase();
  await OtpChallengeModel.createIndexes();
  await OtpRateLimitModel.createIndexes();
});
beforeEach(() => {
  const now = new Date();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

function session(context: ITransactionContext) {
  const active = getMongoSession(context, mongoose.connection);
  if (!active) throw new Error("Expected guarded test transaction");
  return active;
}

function authorization(purpose: OtpPurpose.STUDENT_REGISTRATION | OtpPurpose.FORGOT_PASSWORD | OtpPurpose.CHANGE_PHONE_NUMBER = OtpPurpose.STUDENT_REGISTRATION,
  clientIp = "127.0.0.1"): RevisedOtpAuthorization {
  const common = {
    policyVersion: REVISED_OTP_VERSIONS.POLICY, bindingVersion: REVISED_OTP_VERSIONS.BINDING,
    channel: OtpChannel.SMS as const, subjectId: new Types.ObjectId().toHexString(), destination: phone,
    sessionId: randomUUID(), operationBindingRevision: 0, authorizationExpiresAt: after(new Date(), 3_600_000), clientIp,
  };
  if (purpose === OtpPurpose.STUDENT_REGISTRATION) return { ...common, purpose, subjectType: OtpSubjectType.REGISTRATION_DRAFT, accountId: null, securityVersion: null };
  if (purpose === OtpPurpose.FORGOT_PASSWORD) return { ...common, purpose, subjectType: OtpSubjectType.PASSWORD_RECOVERY_SESSION, accountId: new Types.ObjectId().toHexString(), securityVersion: 1 };
  return { ...common, purpose, subjectType: OtpSubjectType.PROFILE_CHANGE_REQUEST, accountId: new Types.ObjectId().toHexString(), securityVersion: 1 };
}

function reference(result: IRevisedOtpDeliveryDTO) {
  if (result.delivery !== "accepted") throw new Error("Expected committed delivery reference");
  return { challengeId: result.challengeId, generation: result.generation };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

async function fixture(auth = authorization(), manager: ITransactionManager = transactions) {
  const parentId = new Types.ObjectId();
  await parents().insertOne({ _id: parentId, authorization: auth, revoked: false, fence: 0, protectedWrites: 0 });
  const resolver: ResolveRevisedOtpAuthorization = async (context) => {
    const parent = await parents().findOneAndUpdate({ _id: parentId, revoked: false }, { $inc: { fence: 1 } },
      { session: session(context), returnDocument: "after", includeResultMetadata: false });
    return parent?.authorization ?? null;
  };
  const send = vi.fn(async (_message: ISmsOtpMessage, _signal?: AbortSignal): Promise<ISmsDeliveryResult> => accepted);
  const sms = { sendOtp: (message: ISmsOtpMessage, signal?: AbortSignal) => {
    assertTestDatabase();
    expect(getMongoSession(undefined, mongoose.connection)).toBeNull();
    return send(message, signal);
  } };
  const email = { sendOtp: vi.fn(async () => ({ accepted: true, providerMessageId: null })) };
  const issuer = new OtpIssuer(repository, limits, security, manager, sms, email, repository);
  const generate = new GenerateOtpUseCase(issuer);
  const resend = new ResendOtpUseCase(issuer);
  const issue = (requestId: string = randomUUID()) => generate.executeRevised({ requestId }, resolver);
  const replace = (result: IRevisedOtpDeliveryDTO, requestId = randomUUID()) => resend.executeRevised({ ...reference(result), requestId }, resolver);
  const read = () => transactions.execute((context) => repository.findRevisedByBinding({ ...auth, bindingDigest: security.hashRevisedOperationBinding(auth) }, context));
  return { auth, parentId, resolver, send, email, issue, replace, read, generate, resend };
}

async function count(scopeType: OtpRateLimitScope, identity: string, limitType: OtpRateLimitType = OtpRateLimitType.HOURLY_SEND) {
  return transactions.execute(async (context) => (await buckets.findByScope({ scopeType,
    scopeKey: security.hashRateLimitScope(scopeType, identity), limitType }, context))?.eventTimestamps.length ?? 0);
}

function phoneCount() { return count(OtpRateLimitScope.DESTINATION, phone); }

function wrongCode(code: string) { return code === "000000" ? "000001" : "000000"; }

async function replacementPending() {
  const f = await fixture();
  const initial = await f.issue();
  const oldCode = f.send.mock.calls[0][0].otp;
  const old = await f.read();
  if (!old) throw new Error("Expected active initial challenge");
  advance(OTP_CONFIG.RESEND_COOLDOWN_MS);
  const started = deferred<void>();
  const provider = deferred<ISmsDeliveryResult>();
  f.send.mockImplementationOnce(async () => { started.resolve(); return provider.promise; });
  const requestId = randomUUID();
  const response = f.replace(initial, requestId);
  // Surface failure before dispatch instead of leaving the test waiting on a gate.
  await Promise.race([started.promise, response.then(() => { throw new Error("Replacement settled before dispatch"); })]);
  return { ...f, initial, old, oldCode, response, requestId, provider };
}

describe("revised delivery with guarded MongoDB transactions", () => {
  it.each([OtpPurpose.STUDENT_REGISTRATION, OtpPurpose.FORGOT_PASSWORD, OtpPurpose.CHANGE_PHONE_NUMBER] as const)("commits initial %s delivery before returning public metadata", async (purpose) => {
    const f = await fixture(authorization(purpose));
    f.send.mockImplementationOnce(async (message) => {
      const row = await f.read();
      expect(row).toMatchObject({ status: OtpStatus.PENDING_DELIVERY, generation: 0, otpHash: null });
      expect(row?.pendingDelivery?.otpHash).not.toBe(message.otp);
      expect(await phoneCount()).toBe(1);
      return accepted;
    });
    const result = await f.issue();
    expect(result).toEqual({ channel: OtpChannel.SMS, delivery: "accepted", challengeId: (await f.read())?.id, generation: 1 });
    const active = await f.read();
    expect(active).toMatchObject({ status: OtpStatus.ACTIVE, pendingDelivery: null, generation: 1, failedAttempts: 0 });
    expect(active?.issueHistory[0].outcome).toBe("accepted");
    expect(f.send).toHaveBeenCalledTimes(1);
    expect(f.email.sendOtp).not.toHaveBeenCalled();
  });

  it.each(["failed", "uncertain"] as const)("settles %s initial delivery and reserves a later generation only on a new request", async (outcome) => {
    const f = await fixture();
    const request = randomUUID();
    f.send.mockResolvedValueOnce({ outcome });
    await expect(f.issue(request)).resolves.toEqual({ channel: OtpChannel.SMS, delivery: outcome });
    const row = await f.read();
    expect(row).toMatchObject({ generation: 0, nextGeneration: 2, pendingDelivery: null, otpHash: null,
      status: outcome === "failed" ? OtpStatus.DELIVERY_FAILED : OtpStatus.DELIVERY_UNCERTAIN });
    if (!row) throw new Error("Missing initial reservation");
    await expect(verify.executeRevised({ challengeId: row.id, generation: 1, otp: f.send.mock.calls[0][0].otp }, f.resolver))
      .rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    await expect(f.issue(request)).resolves.toEqual({ channel: OtpChannel.SMS, delivery: outcome });
    expect(await phoneCount()).toBe(1);
    advance(OTP_CONFIG.RESEND_COOLDOWN_MS);
    expect(reference(await f.issue()).generation).toBe(2);
    expect((await f.read())?.issueHistory.map((entry) => entry.outcome)).toEqual([outcome, "accepted"]);
    expect(f.send).toHaveBeenCalledTimes(2);
  });

  it.each(["failed", "uncertain"] as const)("preserves old code, expiry and incorrect attempts after %s replacement", async (outcome) => {
    const f = await fixture();
    const initial = await f.issue();
    const oldCode = f.send.mock.calls[0][0].otp;
    await expect(verify.executeRevised({ ...reference(initial), otp: wrongCode(oldCode) }, f.resolver)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    const before = await f.read();
    advance(OTP_CONFIG.RESEND_COOLDOWN_MS);
    f.send.mockResolvedValueOnce({ outcome });
    const requestId = randomUUID();
    await expect(f.replace(initial, requestId)).resolves.toEqual({ channel: OtpChannel.SMS, delivery: outcome });
    expect(await f.read()).toMatchObject({ status: OtpStatus.ACTIVE, generation: 1, otpHash: before?.otpHash, expiresAt: before?.expiresAt,
      failedAttempts: 1, pendingDelivery: null, nextGeneration: 3 });
    await expect(f.replace(initial, requestId)).resolves.toEqual({ channel: OtpChannel.SMS, delivery: outcome });
    expect(await phoneCount()).toBe(2);
    expect(f.send).toHaveBeenCalledTimes(2);
    expect(await count(OtpRateLimitScope.DESTINATION, phone, OtpRateLimitType.VERIFICATION_FAILURE)).toBe(1);
    advance(OTP_CONFIG.RESEND_COOLDOWN_MS);
    expect(reference(await f.replace(initial)).generation).toBe(3);
    expect((await f.read())?.issueHistory.map((entry) => entry.outcome)).toEqual(["accepted", outcome, "accepted"]);
  });

  it("promotes a new generation with a different numeric code and rejects replay of its predecessor", async () => {
    const f = await fixture();
    vi.spyOn(security, "generateOtp").mockReturnValueOnce("123456").mockReturnValueOnce("123456").mockReturnValueOnce("654321");
    const originalRequest = randomUUID();
    const first = await f.issue(originalRequest);
    advance(OTP_CONFIG.RESEND_COOLDOWN_MS);
    const secondRequest = randomUUID();
    const second = await f.replace(first, secondRequest);
    expect(reference(second)).toEqual({ challengeId: reference(first).challengeId, generation: 2 });
    expect(f.send.mock.calls.map(([message]) => message.otp)).toEqual(["123456", "654321"]);
    await expect(f.replace(first, secondRequest)).resolves.toEqual(second);
    await expect(f.issue(originalRequest)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_CONFLICT });
    await expect(verify.executeRevised({ ...reference(first), otp: "123456" }, f.resolver)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect(await phoneCount()).toBe(2);
    expect(f.send).toHaveBeenCalledTimes(2);
    expect((await f.read())?.failedAttempts).toBe(0);
  });

  it("permits only one concurrent initial reservation and charges only its budget", async () => {
    const f = await fixture();
    const outcomes = await Promise.allSettled([f.issue(), f.issue()]);
    expect(outcomes.filter((result) => result.status === "fulfilled" && result.value.delivery === "accepted")).toHaveLength(1);
    expect(await OtpChallengeModel.countDocuments()).toBe(1);
    expect(await phoneCount()).toBe(1);
    expect(f.send).toHaveBeenCalledTimes(1);
  });

  it("permits only one concurrent replacement reservation and does not charge the loser", async () => {
    const f = await fixture();
    const first = await f.issue();
    advance(OTP_CONFIG.RESEND_COOLDOWN_MS);
    const results = await Promise.allSettled([f.replace(first), f.replace(first)]);
    expect(results.filter((result) => result.status === "fulfilled" && result.value.delivery === "accepted")).toHaveLength(1);
    expect(await phoneCount()).toBe(2);
    expect(f.send).toHaveBeenCalledTimes(2);
    expect(await f.read()).toMatchObject({ generation: 2, nextGeneration: 3 });
  });

  it("does not dispatch again for concurrent duplicate correlations during or after pending delivery", async () => {
    const f = await fixture();
    const started = deferred<void>();
    const provider = deferred<ISmsDeliveryResult>();
    f.send.mockImplementationOnce(async () => { started.resolve(); return provider.promise; });
    const requestId = randomUUID();
    const first = f.issue(requestId);
    try {
      await Promise.race([started.promise, first.then(() => { throw new Error("Initial settled before dispatch"); })]);
      await expect(f.issue(requestId.toUpperCase())).resolves.toEqual(uncertain);
      expect(await phoneCount()).toBe(1);
      expect(f.send).toHaveBeenCalledTimes(1);
    } finally { provider.resolve(accepted); }
    const result = await first;
    await expect(f.issue(requestId)).resolves.toEqual(result);
    expect(f.send).toHaveBeenCalledTimes(1);
  });

  it("rolls back all send buckets if a conditional replacement reservation fails", async () => {
    const f = await fixture();
    const first = await f.issue();
    advance(OTP_CONFIG.RESEND_COOLDOWN_MS);
    vi.spyOn(repository, "reserveReplacement").mockResolvedValueOnce(null);
    await expect(f.replace(first)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_CONFLICT });
    expect(await phoneCount()).toBe(1);
    expect((await f.read())?.issueHistory).toHaveLength(1);
    expect(f.send).toHaveBeenCalledTimes(1);
  });

  it("never dispatches when a reservation write throws and the transaction aborts", async () => {
    const f = await fixture();
    vi.spyOn(repository, "reserveInitial").mockRejectedValueOnce(new Error("synthetic transaction failure"));
    await expect(f.issue()).resolves.toEqual(uncertain);
    expect(await phoneCount()).toBe(0);
    expect(await OtpChallengeModel.countDocuments()).toBe(0);
    expect(f.send).not.toHaveBeenCalled();
  });

  it("reconciles a committed but unconfirmed reservation without dispatching or refunding it", async () => {
    let ambiguous = true;
    const manager: ITransactionManager = {
      async execute(operation) {
        const result = await transactions.execute(operation);
        if (ambiguous) { ambiguous = false; throw new Error("synthetic unconfirmed commit"); }
        return result;
      },
    };
    const f = await fixture(authorization(), manager);
    const requestId = randomUUID();
    await expect(f.issue(requestId)).resolves.toEqual(uncertain);
    expect((await f.read())?.pendingDelivery).not.toBeNull();
    expect(f.send).not.toHaveBeenCalled();
    await expect(f.issue(requestId)).resolves.toEqual(uncertain);
    advance(OTP_CONFIG.PENDING_DELIVERY_TIMEOUT_MS);
    await expect(f.issue()).rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
    expect(await f.read()).toMatchObject({ status: OtpStatus.DELIVERY_UNCERTAIN, pendingDelivery: null, nextGeneration: 2 });
    expect((await f.read())?.issueHistory[0].outcome).toBe("uncertain");
    expect(await phoneCount()).toBe(1);
    expect(f.send).not.toHaveBeenCalled();
  });

  it("reconciles an abandoned replacement separately from a denied new reservation", async () => {
    let calls = 0;
    const manager: ITransactionManager = {
      async execute(operation) {
        const result = await transactions.execute(operation);
        if (++calls === 3) throw new Error("synthetic unconfirmed replacement commit");
        return result;
      },
    };
    const f = await fixture(authorization(), manager);
    const first = await f.issue();
    const active = await f.read();
    advance(OTP_CONFIG.RESEND_COOLDOWN_MS);
    await expect(f.replace(first)).resolves.toEqual(uncertain);
    expect((await f.read())?.pendingDelivery?.generation).toBe(2);
    expect(f.send).toHaveBeenCalledTimes(1);
    advance(OTP_CONFIG.PENDING_DELIVERY_TIMEOUT_MS);
    await expect(f.replace(first)).rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
    expect(await f.read()).toMatchObject({ status: OtpStatus.ACTIVE, generation: 1, nextGeneration: 3,
      otpHash: active?.otpHash, expiresAt: active?.expiresAt, pendingDelivery: null });
    expect((await f.read())?.issueHistory.map((entry) => entry.outcome)).toEqual(["accepted", "uncertain"]);
    expect(await phoneCount()).toBe(2);
    expect(f.send).toHaveBeenCalledTimes(1);
  });

  it("returns uncertainty after an unconfirmed finalization and only replays a committed active reference", async () => {
    let calls = 0;
    const manager: ITransactionManager = {
      async execute(operation) {
        const result = await transactions.execute(operation);
        if (++calls === 2) throw new Error("synthetic lost finalization response");
        return result;
      },
    };
    const f = await fixture(authorization(), manager);
    const requestId = randomUUID();
    await expect(f.issue(requestId)).resolves.toEqual(uncertain);
    expect((await f.read())?.status).toBe(OtpStatus.ACTIVE);
    expect(reference(await f.issue(requestId)).generation).toBe(1);
    expect(f.send).toHaveBeenCalledTimes(1);
    expect(await phoneCount()).toBe(1);
    advance(OTP_CONFIG.VALIDITY_MS);
    await expect(f.issue(requestId)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_CONFLICT });
    expect(f.send).toHaveBeenCalledTimes(1);
  });

  it("settles an abandoned initial reservation after provider acceptance and failed finalization", async () => {
    const f = await fixture();
    const request = randomUUID();
    vi.spyOn(repository, "promoteCandidate").mockResolvedValueOnce(null);
    await expect(f.issue(request)).resolves.toEqual(uncertain);
    expect(await f.read()).toMatchObject({ status: OtpStatus.PENDING_DELIVERY, generation: 0 });
    advance(OTP_CONFIG.PENDING_DELIVERY_TIMEOUT_MS);
    await expect(f.issue(request)).resolves.toEqual(uncertain);
    expect(await f.read()).toMatchObject({ status: OtpStatus.DELIVERY_UNCERTAIN, pendingDelivery: null, otpHash: null });
    expect(f.send).toHaveBeenCalledTimes(1);
    expect(await phoneCount()).toBe(1);
  });

  it("cancels a pending replacement when its old code verifies during dispatch", async () => {
    const f = await replacementPending();
    try {
      await verify.executeRevised({ ...reference(f.initial), otp: f.oldCode }, f.resolver);
    } finally { f.provider.resolve(accepted); }
    await expect(f.response).resolves.toEqual(uncertain);
    const row = await f.read();
    expect(row).toMatchObject({ status: OtpStatus.VERIFIED, pendingDelivery: null, otpHash: null, generation: 1 });
    expect(row?.issueHistory[1].outcome).toBe("invalidated");
    expect(await phoneCount()).toBe(2);
  });

  it("does not reactivate an operation whose proof is consumed during replacement dispatch", async () => {
    const f = await replacementPending();
    try {
      const ref = reference(f.initial);
      await verify.executeRevised({ ...ref, otp: f.oldCode }, f.resolver);
      await transactions.execute(async (context) => {
        await proofs.consumeRevised(ref, f.resolver, context);
        await parents().updateOne({ _id: f.parentId }, { $inc: { protectedWrites: 1 } }, { session: session(context) });
      });
    } finally { f.provider.resolve(accepted); }
    await expect(f.response).resolves.toEqual(uncertain);
    expect(await f.read()).toMatchObject({ status: OtpStatus.CONSUMED, pendingDelivery: null, otpHash: null });
    await expect(f.replace(f.initial)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_CONFLICT });
    expect(f.send).toHaveBeenCalledTimes(2);
  });

  it("cancels pending delivery on challenge lock and prevents late provider acceptance", async () => {
    const f = await replacementPending();
    try {
      for (let attempt = 0; attempt < OTP_CONFIG.MAX_INCORRECT_ATTEMPTS_PER_CHALLENGE; attempt++) {
        await expect(verify.executeRevised({ ...reference(f.initial), otp: wrongCode(f.oldCode) }, f.resolver))
          .rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
      }
    } finally { f.provider.resolve(accepted); }
    await expect(f.response).resolves.toEqual(uncertain);
    expect(await f.read()).toMatchObject({ status: OtpStatus.LOCKED, pendingDelivery: null, otpHash: null, failedAttempts: 5 });
    expect(await count(OtpRateLimitScope.DESTINATION, phone, OtpRateLimitType.VERIFICATION_FAILURE)).toBe(5);
  });

  it("re-reads the current revision after a non-locking incorrect attempt during dispatch", async () => {
    const f = await replacementPending();
    try {
      const pending = (await f.read())?.pendingDelivery;
      await expect(verify.executeRevised({ ...reference(f.initial), otp: wrongCode(f.oldCode) }, f.resolver))
        .rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
      expect((await f.read())?.pendingDelivery).toEqual(pending);
      expect((await f.read())?.failedAttempts).toBe(1);
    } finally { f.provider.resolve(accepted); }
    expect(reference(await f.response).generation).toBe(2);
    expect(await f.read()).toMatchObject({ status: OtpStatus.ACTIVE, generation: 2, failedAttempts: 0, pendingDelivery: null });
    expect(await count(OtpRateLimitScope.DESTINATION, phone, OtpRateLimitType.VERIFICATION_FAILURE)).toBe(1);
  });

  it("prevents activation when authoritative parent authorization is revoked after dispatch starts", async () => {
    const f = await fixture();
    const started = deferred<void>();
    const provider = deferred<ISmsDeliveryResult>();
    f.send.mockImplementationOnce(async () => { started.resolve(); return provider.promise; });
    const result = f.issue();
    try {
      await Promise.race([started.promise, result.then(() => { throw new Error("Initial settled before dispatch"); })]);
      await parents().updateOne({ _id: f.parentId }, { $set: { revoked: true } });
    } finally { provider.resolve(accepted); }
    await expect(result).resolves.toEqual(uncertain);
    const row = await f.read();
    expect(row).toMatchObject({ status: OtpStatus.PENDING_DELIVERY, generation: 0, otpHash: null });
    if (!row) throw new Error("Missing reserved challenge");
    await expect(verify.executeRevised({ challengeId: row.id, generation: 1, otp: f.send.mock.calls[0][0].otp }, f.resolver))
      .rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect(f.send).toHaveBeenCalledTimes(1);
    expect(await phoneCount()).toBe(1);
  });

  it("rejects late provider acceptance after the pending deadline and preserves the old expiry", async () => {
    const f = await replacementPending();
    try { advance(OTP_CONFIG.PENDING_DELIVERY_TIMEOUT_MS); } finally { f.provider.resolve(accepted); }
    await expect(f.response).resolves.toEqual(uncertain);
    expect(await f.read()).toMatchObject({ status: OtpStatus.ACTIVE, generation: 1, expiresAt: f.old.expiresAt,
      otpHash: f.old.otpHash, pendingDelivery: null });
    expect((await f.read())?.issueHistory[1].outcome).toBe("uncertain");
    expect(f.send).toHaveBeenCalledTimes(2);
  });

  it("shares the five-per-hour phone budget across all canonical purposes", async () => {
    const purposes = [OtpPurpose.STUDENT_REGISTRATION, OtpPurpose.FORGOT_PASSWORD, OtpPurpose.CHANGE_PHONE_NUMBER] as const;
    for (let index = 0; index < OTP_CONFIG.MAX_HOURLY_SENDS_PER_PHONE; index++) {
      const f = await fixture(authorization(purposes[index % purposes.length], `127.0.0.${index + 1}`));
      expect((await f.issue()).delivery).toBe("accepted");
    }
    const sixth = await fixture(authorization(OtpPurpose.CHANGE_PHONE_NUMBER, "127.0.0.6"));
    await expect(sixth.issue()).rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
    expect(sixth.send).not.toHaveBeenCalled();
    expect(await phoneCount()).toBe(5);
    expect(await OtpChallengeModel.countDocuments()).toBe(5);
  });

  it("rejects new correlations at the history bound without evicting old requests or charging a send", async () => {
    const f = await fixture();
    const requestId = randomUUID();
    const first = await f.issue(requestId);
    const row = await f.read();
    if (!row) throw new Error("Missing active challenge");
    const history: IOtpIssueHistoryEntry[] = [...row.issueHistory];
    for (let generation = 2; generation <= OTP_CONFIG.MAX_ISSUE_HISTORY_ENTRIES; generation++) {
      history.push({ generation, requestIdDigest: sha(`synthetic-history-${generation}`), outcome: "failed", occurredAt: new Date() });
    }
    assertTestDatabase();
    await OtpChallengeModel.updateOne({ _id: row.id }, { $set: { issueHistory: history, nextGeneration: history.length + 1 } }, { runValidators: true });
    advance(OTP_CONFIG.RESEND_COOLDOWN_MS);
    await expect(f.replace(first)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_CONFLICT });
    await expect(f.issue(requestId)).resolves.toEqual(first);
    expect((await f.read())?.issueHistory).toEqual(history);
    expect(await phoneCount()).toBe(1);
    expect(f.send).toHaveBeenCalledTimes(1);
  });

  it("bounds pending delivery and promoted validity to the original parent expiry", async () => {
    const auth = { ...authorization(), authorizationExpiresAt: after(new Date(), 20_000) };
    const f = await fixture(auth);
    f.send.mockImplementationOnce(async () => {
      expect((await f.read())?.pendingDelivery?.deliveryExpiresAt).toEqual(auth.authorizationExpiresAt);
      return accepted;
    });
    const result = await f.issue();
    expect(reference(result).generation).toBe(1);
    expect((await f.read())?.expiresAt).toEqual(auth.authorizationExpiresAt);
    vi.setSystemTime(auth.authorizationExpiresAt);
    await expect(f.replace(result)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect(f.send).toHaveBeenCalledTimes(1);
  });
});
