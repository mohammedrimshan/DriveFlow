import "../../setup/integration-setup.js";

import { createHash, randomUUID } from "node:crypto";
import mongoose, { Types } from "mongoose";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { OTP_CONFIG, REVISED_OTP_VERSIONS } from "../../../src/config/otp.config.js";
import { getMongoSession } from "../../../src/infrastructure/database/mongodb/mongo-transaction-context.js";
import { MongoTransactionManager } from "../../../src/infrastructure/database/mongodb/mongo-transaction-manager.js";
import { resolveRevisedOtpOperation, type RevisedOtpAuthorization, type ResolveRevisedOtpAuthorization } from "../../../src/modules/otp/application/services/otp-authorization.js";
import { OtpProofConsumptionService } from "../../../src/modules/otp/application/services/otp-proof-consumption.service.js";
import { OtpRateLimits } from "../../../src/modules/otp/application/services/otp-rate-limits.js";
import { runOtpTransaction } from "../../../src/modules/otp/application/services/otp-errors.js";
import { VerifyOtpUseCase } from "../../../src/modules/otp/application/use-cases/verify-otp.use-case.js";
import type { IRevisedOtpChallenge } from "../../../src/modules/otp/domain/entities/otp-challenge.entity.js";
import type { RevisedOtpCondition, RevisedOtpDeliveryCondition } from "../../../src/modules/otp/domain/repositories/otp-challenge.repository.interface.js";
import { OtpChallengeModel } from "../../../src/modules/otp/infrastructure/models/otp-challenge.model.js";
import { OtpRateLimitModel } from "../../../src/modules/otp/infrastructure/models/otp-rate-limit.model.js";
import { OtpChallengeRepository } from "../../../src/modules/otp/infrastructure/repositories/otp-challenge.repository.js";
import { OtpRateLimitRepository } from "../../../src/modules/otp/infrastructure/repositories/otp-rate-limit.repository.js";
import { NodeOtpSecurityService } from "../../../src/modules/otp/infrastructure/services/node-otp-security.service.js";
import { ErrorCode, OtpChannel, OtpPurpose, OtpRateLimitScope, OtpRateLimitType, OtpStatus, OtpSubjectType } from "../../../src/shared/constants/enums/index.js";
import type { ITransactionContext } from "../../../src/shared/interfaces/transaction-context.interface.js";
import { assertTestDatabase } from "../../setup/test-database.js";

const transactions = new MongoTransactionManager();
const repository = new OtpChallengeRepository();
const buckets = new OtpRateLimitRepository();
const security = new NodeOtpSecurityService("ab".repeat(32));
const limits = new OtpRateLimits(buckets, security);
const verify = new VerifyOtpUseCase(repository, limits, security, transactions, repository);
const proofs = new OtpProofConsumptionService(repository, security, repository);
const otp = "123456";
const replacementOtp = "654321";
const phone = "+919876543210";
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const after = (now: Date, ms: number) => new Date(now.getTime() + ms);

// A synthetic test-only authorization dependency exercises real MongoDB write fences.
// It is isolated from production models, resolvers and DI; no registration or recovery
// workflow is implemented here. The shared integration setup clears this collection.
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
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

function session(context: ITransactionContext) {
  const active = getMongoSession(context, mongoose.connection);
  if (!active) throw new Error("Expected a test transaction");
  return active;
}

function makeAuthorization(now: Date, purpose: OtpPurpose.STUDENT_REGISTRATION | OtpPurpose.FORGOT_PASSWORD | OtpPurpose.CHANGE_PHONE_NUMBER,
  destination = phone, accountId = new Types.ObjectId().toHexString(), clientIp = "127.0.0.1"): RevisedOtpAuthorization {
  const common = {
    policyVersion: REVISED_OTP_VERSIONS.POLICY, bindingVersion: REVISED_OTP_VERSIONS.BINDING,
    channel: OtpChannel.SMS as const, subjectId: new Types.ObjectId().toHexString(), destination,
    sessionId: randomUUID(), operationBindingRevision: 0, authorizationExpiresAt: after(now, 3_600_000), clientIp,
  };
  if (purpose === OtpPurpose.STUDENT_REGISTRATION) return { ...common, purpose, subjectType: OtpSubjectType.REGISTRATION_DRAFT, accountId: null, securityVersion: null };
  if (purpose === OtpPurpose.FORGOT_PASSWORD) return { ...common, purpose, subjectType: OtpSubjectType.PASSWORD_RECOVERY_SESSION, accountId, securityVersion: 1 };
  return { ...common, purpose, subjectType: OtpSubjectType.PROFILE_CHANGE_REQUEST, accountId, securityVersion: 1 };
}

async function addParent(authorization: RevisedOtpAuthorization) {
  const id = new Types.ObjectId();
  await parents().insertOne({ _id: id, authorization, revoked: false, fence: 0, protectedWrites: 0 });
  const resolver: ResolveRevisedOtpAuthorization = async (context) => {
    const parent = await parents().findOneAndUpdate({ _id: id, revoked: false }, { $inc: { fence: 1 } },
      { session: session(context), returnDocument: "after", includeResultMetadata: false });
    return parent?.authorization ?? null;
  };
  return { id, resolver };
}

function condition(challenge: IRevisedOtpChallenge, now: Date): RevisedOtpCondition {
  const common = { id: challenge.id, channel: challenge.channel, subjectId: challenge.subjectId,
    destination: challenge.destination, bindingDigest: challenge.bindingDigest, policyVersion: challenge.policyVersion,
    bindingVersion: challenge.bindingVersion, operationBindingRevision: challenge.operationBindingRevision,
    authorizationExpiresAt: challenge.authorizationExpiresAt, expectedRevision: challenge.revision,
    expectedGeneration: challenge.generation, now };
  if (challenge.purpose === OtpPurpose.STUDENT_REGISTRATION) return { ...common, purpose: challenge.purpose, subjectType: challenge.subjectType };
  if (challenge.purpose === OtpPurpose.FORGOT_PASSWORD) return { ...common, purpose: challenge.purpose, subjectType: challenge.subjectType };
  return { ...common, purpose: challenge.purpose, subjectType: challenge.subjectType };
}

function delivery(challenge: IRevisedOtpChallenge, now: Date): RevisedOtpDeliveryCondition {
  if (!challenge.pendingDelivery) throw new Error("Expected test candidate");
  return { ...condition(challenge, now), candidateGeneration: challenge.pendingDelivery.generation,
    requestIdDigest: challenge.pendingDelivery.requestIdDigest, dispatchOwnerDigest: challenge.pendingDelivery.dispatchOwnerDigest };
}

async function seed(authorization = makeAuthorization(new Date(), OtpPurpose.STUDENT_REGISTRATION),
  now = new Date(), activate = true) {
  const parent = await addParent(authorization);
  const id = new Types.ObjectId().toHexString();
  const pending = await runOtpTransaction(transactions, async (context) => {
    const operation = await resolveRevisedOtpOperation(parent.resolver, security, context);
    return limits.reserveRevisedCandidate(operation, now, context, (tx) => repository.reserveInitial(operation, id, {
      generation: 1, requestIdDigest: sha(`request:${id}`), dispatchOwnerDigest: sha(`owner:${id}`),
      otpHash: security.hashRevisedOtp(otp, { ...operation, challengeId: id, generation: 1 }),
    }, now, tx));
  });
  const challenge = activate ? await transactions.execute((context) => repository.promoteCandidate(delivery(pending, now), null, context)) : pending;
  if (!challenge) throw new Error("Expected test activation");
  const reference = { challengeId: id, generation: 1 };
  const read = () => transactions.execute((context) => repository.findRevisedByBinding({
    ...authorization, bindingDigest: security.hashRevisedOperationBinding(authorization),
  }, context));
  return { ...parent, challenge, reference, authorization, read, verify: (code = otp, resolver = parent.resolver) => verify.executeRevised({ ...reference, otp: code }, resolver) };
}

async function pendingReplacement() {
  const now = new Date();
  const f = await seed(makeAuthorization(now, OtpPurpose.STUDENT_REGISTRATION), after(now, -OTP_CONFIG.RESEND_COOLDOWN_MS - 1000));
  const replacement = await runOtpTransaction(transactions, async (context) => {
    const operation = await resolveRevisedOtpOperation(f.resolver, security, context);
    return limits.reserveRevisedCandidate(operation, now, context, (tx) => repository.reserveReplacement(condition(f.challenge, now), {
      generation: 2, requestIdDigest: sha("replacement-request"), dispatchOwnerDigest: sha("replacement-owner"),
      otpHash: security.hashRevisedOtp(replacementOtp, { ...operation, challengeId: f.challenge.id, generation: 2 }),
    }, tx));
  });
  return { ...f, replacement };
}

function count(scopeType: OtpRateLimitScope, identity: string) {
  return transactions.execute(async (context) => (await buckets.findByScope({ scopeType,
    scopeKey: security.hashRateLimitScope(scopeType, identity), limitType: OtpRateLimitType.VERIFICATION_FAILURE,
  }, context))?.eventTimestamps.length ?? 0);
}

function consume(f: Awaited<ReturnType<typeof seed>>, resolver = f.resolver) {
  return transactions.execute((context) => proofs.consumeRevised(f.reference, resolver, context));
}

function gate() {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => { open = resolve; });
  return { promise, open };
}

describe("revised OTP verification and proof consumption (guarded MongoDB)", () => {
  it.each([OtpPurpose.STUDENT_REGISTRATION, OtpPurpose.FORGOT_PASSWORD, OtpPurpose.CHANGE_PHONE_NUMBER] as const)("verifies eligible %s and returns only public metadata", async (purpose) => {
    const f = await seed(makeAuthorization(new Date(), purpose));
    const response = await f.verify();
    expect(response).toEqual({ ...f.reference, verified: true, proofExpiresIn: expect.any(Number) });
    expect(response.proofExpiresIn).toBeLessThanOrEqual(600);
    expect(await f.read()).toMatchObject({ status: OtpStatus.VERIFIED, otpHash: null, pendingDelivery: null });
    const expiry = (await f.read())?.proofExpiresAt;
    await expect(f.verify()).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect((await f.read())?.proofExpiresAt).toEqual(expiry);
  });

  it("rejects incompatible account, session, purpose, subject, phone, revision and security version", async () => {
    const authorization = makeAuthorization(new Date(), OtpPurpose.FORGOT_PASSWORD);
    const f = await seed(authorization);
    // Each mutation represents a separately fenced synthetic parent, never client-supplied fields.
    const mutations: RevisedOtpAuthorization[] = [
      { ...authorization, subjectId: new Types.ObjectId().toHexString() },
      { ...authorization, sessionId: randomUUID() }, { ...authorization, destination: "+919876543211" },
      { ...authorization, operationBindingRevision: 1 },
      makeAuthorization(new Date(), OtpPurpose.CHANGE_PHONE_NUMBER),
    ];
    if (authorization.purpose !== OtpPurpose.FORGOT_PASSWORD) throw new Error("Expected recovery binding");
    mutations.push({ ...authorization, accountId: new Types.ObjectId().toHexString() }, { ...authorization, securityVersion: 2 });
    for (const changed of mutations) {
      const parent = await addParent(changed);
      await expect(f.verify(otp, parent.resolver)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    }
    expect((await f.read())?.failedAttempts).toBe(0);
    expect(await count(OtpRateLimitScope.DESTINATION, phone)).toBe(0);
  });

  it("rejects pending initial and replacement generations without charging the active code", async () => {
    const initial = await seed(makeAuthorization(new Date(), OtpPurpose.FORGOT_PASSWORD), new Date(), false);
    await expect(initial.verify()).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    const f = await pendingReplacement();
    await expect(verify.executeRevised({ challengeId: f.challenge.id, generation: 2, otp: replacementOtp }, f.resolver))
      .rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect((await f.read())?.failedAttempts).toBe(0);
    expect(await count(OtpRateLimitScope.DESTINATION, phone)).toBe(0);
    const promoted = await transactions.execute((context) => repository.promoteCandidate(delivery(f.replacement, new Date()), null, context));
    expect(promoted?.generation).toBe(2);
    await expect(f.verify()).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect((await f.read())?.failedAttempts).toBe(0);
  });

  it("rejects an OTP at its exact expiry and does not charge failures", async () => {
    const now = new Date();
    const f = await seed(makeAuthorization(now, OtpPurpose.STUDENT_REGISTRATION), after(now, -OTP_CONFIG.VALIDITY_MS + 10_000));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(f.challenge.expiresAt);
    await expect(f.verify()).rejects.toMatchObject({ errorCode: ErrorCode.OTP_EXPIRED });
    expect((await f.read())?.failedAttempts).toBe(0);
  });

  it("clamps OTP and proof expiry to the original authorization and rejects exact expiry", async () => {
    const now = new Date();
    const authorization = { ...makeAuthorization(now, OtpPurpose.STUDENT_REGISTRATION), authorizationExpiresAt: after(now, 30_000) };
    const f = await seed(authorization, now);
    expect(f.challenge.expiresAt).toEqual(authorization.authorizationExpiresAt);
    await f.verify();
    expect((await f.read())?.proofExpiresAt).toEqual(authorization.authorizationExpiresAt);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(authorization.authorizationExpiresAt);
    await expect(consume(f)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect((await f.read())?.consumedAt).toBeNull();
  });

  it("commits incorrect attempts and all persistent scopes before returning invalid OTP", async () => {
    const f = await seed(makeAuthorization(new Date(), OtpPurpose.FORGOT_PASSWORD));
    await expect(f.verify("000000")).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect((await f.read())?.failedAttempts).toBe(1);
    expect(await count(OtpRateLimitScope.DESTINATION, phone)).toBe(1);
    expect(await count(OtpRateLimitScope.IP_ADDRESS, f.authorization.clientIp)).toBe(1);
    expect(await count(OtpRateLimitScope.SUBJECT, JSON.stringify([f.authorization.subjectType, f.authorization.subjectId]))).toBe(1);
    if (!f.authorization.accountId) throw new Error("Expected account binding");
    expect(await count(OtpRateLimitScope.ACCOUNT, f.authorization.accountId)).toBe(1);
  });

  it("rolls back every failure bucket if the conditional challenge write loses", async () => {
    const f = await seed();
    vi.spyOn(repository, "recordRevisedFailedAttempt").mockResolvedValueOnce(null);
    await expect(f.verify("000000")).rejects.toMatchObject({ errorCode: ErrorCode.OTP_CONFLICT });
    expect((await f.read())?.failedAttempts).toBe(0);
    expect(await count(OtpRateLimitScope.DESTINATION, phone)).toBe(0);
    expect(await count(OtpRateLimitScope.IP_ADDRESS, f.authorization.clientIp)).toBe(0);
  });

  it("preserves pending ownership after a wrong attempt and cancels it on successful verification", async () => {
    const f = await pendingReplacement();
    await expect(f.verify("000000")).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect((await f.read())?.pendingDelivery).toEqual(f.replacement.pendingDelivery);
    await f.verify();
    const verified = await f.read();
    expect(verified).toMatchObject({ status: OtpStatus.VERIFIED, pendingDelivery: null });
    expect(verified?.issueHistory[1].outcome).toBe("invalidated");
    expect(await transactions.execute((context) => repository.promoteCandidate(delivery(f.replacement, new Date()), null, context))).toBeNull();
  });

  it("atomically caps concurrent incorrect attempts and prevents late promotion after locking", async () => {
    const f = await pendingReplacement();
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => f.verify("000000")));
    expect(results.every((result) => result.status === "rejected")).toBe(true);
    const locked = await f.read();
    expect(locked).toMatchObject({ status: OtpStatus.LOCKED, failedAttempts: 5, pendingDelivery: null, otpHash: null });
    expect(await count(OtpRateLimitScope.DESTINATION, phone)).toBe(5);
    expect(await count(OtpRateLimitScope.IP_ADDRESS, f.authorization.clientIp)).toBe(5);
    expect(locked?.issueHistory[1].outcome).toBe("invalidated");
    expect(await transactions.execute((context) => repository.promoteCandidate(delivery(f.replacement, new Date()), null, context))).toBeNull();
  });

  it("allows only one concurrent successful verification", async () => {
    const f = await seed();
    const results = await Promise.allSettled([f.verify(), f.verify()]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect((await f.read())?.status).toBe(OtpStatus.VERIFIED);
  });

  it("does not block a valid fifth code during the send recovery cooldown", async () => {
    const now = new Date();
    const start = after(now, -4 * OTP_CONFIG.RESEND_COOLDOWN_MS - 1000);
    const f = await seed(makeAuthorization(now, OtpPurpose.STUDENT_REGISTRATION), start);
    let current = f.challenge;
    for (let generation = 2; generation <= OTP_CONFIG.MAX_SENDS_PER_CYCLE; generation++) {
      const at = after(start, (generation - 1) * OTP_CONFIG.RESEND_COOLDOWN_MS);
      const code = String(123455 + generation);
      const pending = await runOtpTransaction(transactions, async (context) => {
        const operation = await resolveRevisedOtpOperation(f.resolver, security, context);
        return limits.reserveRevisedCandidate(operation, at, context, (tx) => repository.reserveReplacement(condition(current, at), {
          generation, requestIdDigest: sha(`recovery-request-${generation}`), dispatchOwnerDigest: sha(`recovery-owner-${generation}`),
          otpHash: security.hashRevisedOtp(code, { ...operation, challengeId: current.id, generation }),
        }, tx));
      });
      const promoted = await transactions.execute((context) => repository.promoteCandidate(delivery(pending, at), null, context));
      if (!promoted) throw new Error("Expected candidate promotion");
      current = promoted;
    }
    await expect(verify.executeRevised({ challengeId: current.id, generation: current.generation,
      otp: String(123455 + OTP_CONFIG.MAX_SENDS_PER_CYCLE) }, f.resolver)).resolves.toMatchObject({ verified: true });
  });

  it("shares destination failure limits across changing IPs and canonical purposes", async () => {
    const now = new Date();
    const first = await seed(makeAuthorization(now, OtpPurpose.STUDENT_REGISTRATION, phone, undefined, "127.0.0.1"));
    const second = await seed(makeAuthorization(now, OtpPurpose.FORGOT_PASSWORD, phone, undefined, "127.0.0.2"));
    const third = await seed(makeAuthorization(now, OtpPurpose.CHANGE_PHONE_NUMBER, phone, undefined, "127.0.0.3"));
    for (const f of [first, second]) {
      for (let attempt = 0; attempt < 5; attempt++) await expect(f.verify("000000")).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    }
    await expect(third.verify()).rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
    await expect(verify.executeRevised({ ...third.reference, generation: 2, otp }, third.resolver))
      .rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
    expect(await count(OtpRateLimitScope.DESTINATION, phone)).toBe(10);
    expect((await third.read())?.failedAttempts).toBe(0);
  });

  it("serializes concurrent failures across different authorized parents at the aggregate boundary", async () => {
    const now = new Date();
    const first = await seed(makeAuthorization(now, OtpPurpose.STUDENT_REGISTRATION, phone, undefined, "127.0.0.1"));
    const second = await seed(makeAuthorization(now, OtpPurpose.FORGOT_PASSWORD, phone, undefined, "127.0.0.2"));
    const third = await seed(makeAuthorization(now, OtpPurpose.CHANGE_PHONE_NUMBER, phone, undefined, "127.0.0.3"));
    for (let attempt = 0; attempt < 5; attempt++) await expect(first.verify("000000")).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    for (let attempt = 0; attempt < 4; attempt++) await expect(second.verify("000000")).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    const results = await Promise.allSettled([second.verify("000000"), third.verify("000000")]);
    expect(results).toEqual(expect.arrayContaining([
      expect.objectContaining({ status: "rejected", reason: expect.objectContaining({ errorCode: ErrorCode.OTP_INVALID }) }),
      expect.objectContaining({ status: "rejected", reason: expect.objectContaining({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED }) }),
    ]));
    expect(await count(OtpRateLimitScope.DESTINATION, phone)).toBe(10);
    expect(((await second.read())?.failedAttempts ?? 0) + ((await third.read())?.failedAttempts ?? 0)).toBe(5);
  });

  it("allows a legitimate trusted IP change without altering the operation binding", async () => {
    const f = await seed();
    const changedIp: ResolveRevisedOtpAuthorization = async (context) => {
      const authorized = await f.resolver(context);
      return authorized ? { ...authorized, clientIp: "127.0.0.2" } : null;
    };
    await expect(f.verify("000000", changedIp)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect(await count(OtpRateLimitScope.IP_ADDRESS, "127.0.0.2")).toBe(1);
    expect(await count(OtpRateLimitScope.IP_ADDRESS, "127.0.0.1")).toBe(0);
    await expect(f.verify()).resolves.toMatchObject({ verified: true });
  });

  it("shares account limits across changing phone numbers and IPs", async () => {
    const now = new Date();
    const account = new Types.ObjectId().toHexString();
    const first = await seed(makeAuthorization(now, OtpPurpose.FORGOT_PASSWORD, phone, account, "127.0.0.1"));
    const second = await seed(makeAuthorization(now, OtpPurpose.CHANGE_PHONE_NUMBER, "+919876543211", account, "127.0.0.2"));
    const third = await seed(makeAuthorization(now, OtpPurpose.CHANGE_PHONE_NUMBER, "+919876543212", account, "127.0.0.3"));
    for (const f of [first, second]) {
      for (let attempt = 0; attempt < 5; attempt++) await expect(f.verify("000000")).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    }
    await expect(third.verify()).rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
    expect(await count(OtpRateLimitScope.ACCOUNT, account)).toBe(10);
  });

  it("shares trusted IP limits across phones and accounts including mapped IP representations", async () => {
    const now = new Date();
    const first = await seed(makeAuthorization(now, OtpPurpose.STUDENT_REGISTRATION, phone));
    const second = await seed(makeAuthorization(now, OtpPurpose.FORGOT_PASSWORD, "+919876543211"));
    const third = await seed(makeAuthorization(now, OtpPurpose.CHANGE_PHONE_NUMBER, "+919876543212", undefined, "::ffff:127.0.0.1"));
    for (const f of [first, second]) {
      for (let attempt = 0; attempt < 5; attempt++) await expect(f.verify("000000")).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    }
    await expect(third.verify()).rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
    expect(await count(OtpRateLimitScope.IP_ADDRESS, "127.0.0.1")).toBe(10);
  });

  it("rechecks a concurrently revoked parent after a real transaction write conflict", async () => {
    const f = await seed();
    const read = gate();
    const resume = gate();
    let calls = 0;
    const resolver: ResolveRevisedOtpAuthorization = async (context) => {
      calls++;
      const parent = await parents().findOne({ _id: f.id, revoked: false }, { session: session(context) });
      if (!parent) return null;
      if (calls === 1) { read.open(); await resume.promise; }
      const fenced = await parents().findOneAndUpdate({ _id: f.id, revoked: false, fence: parent.fence }, { $inc: { fence: 1 } },
        { session: session(context), returnDocument: "after", includeResultMetadata: false });
      return fenced?.authorization ?? null;
    };
    const result = f.verify(otp, resolver);
    const settled = result.then((value) => ({ value }), (error: unknown) => ({ error }));
    try {
      await Promise.race([read.promise, settled.then(() => { throw new Error("Verification settled before the revocation gate"); })]);
      await parents().updateOne({ _id: f.id }, { $set: { revoked: true } });
    } finally { resume.open(); }
    expect(await settled).toMatchObject({ error: { errorCode: ErrorCode.OTP_INVALID } });
    expect(calls).toBeGreaterThanOrEqual(2);
    expect((await f.read())?.status).toBe(OtpStatus.ACTIVE);
    expect(await count(OtpRateLimitScope.DESTINATION, phone)).toBe(0);
  });

  it("consumes a matching proof once and commits its protected write in the same transaction", async () => {
    const f = await seed();
    await f.verify();
    await transactions.execute(async (context) => {
      await proofs.consumeRevised(f.reference, f.resolver, context);
      await parents().updateOne({ _id: f.id }, { $inc: { protectedWrites: 1 } }, { session: session(context) });
    });
    expect((await f.read())?.status).toBe(OtpStatus.CONSUMED);
    expect((await parents().findOne({ _id: f.id }))?.protectedWrites).toBe(1);
    await expect(consume(f)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    await expect(f.verify()).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
  });

  it("prevents concurrent double consumption", async () => {
    const f = await seed();
    await f.verify();
    const results = await Promise.allSettled([consume(f), consume(f)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect((await f.read())?.status).toBe(OtpStatus.CONSUMED);
  });

  it("rejects cross-purpose, cross-session, stale and revoked proofs", async () => {
    const f = await seed();
    await f.verify();
    const other = await addParent(makeAuthorization(new Date(), OtpPurpose.FORGOT_PASSWORD));
    const changedSession = await addParent({ ...f.authorization, sessionId: randomUUID() });
    await expect(consume(f, other.resolver)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    await expect(consume(f, changedSession.resolver)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    await expect(transactions.execute((context) => proofs.consumeRevised({ ...f.reference, generation: 2 }, f.resolver, context)))
      .rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    await parents().updateOne({ _id: f.id }, { $set: { revoked: true } });
    await expect(consume(f)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect((await f.read())?.status).toBe(OtpStatus.VERIFIED);
  });

  it("rejects active and locked challenges as proofs and requires a transaction context", async () => {
    const f = await seed();
    // @ts-expect-error Deliberately exercise missing runtime transaction context.
    await expect(proofs.consumeRevised(f.reference, f.resolver)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    await expect(consume(f)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    for (let attempt = 0; attempt < OTP_CONFIG.MAX_INCORRECT_ATTEMPTS_PER_CHALLENGE; attempt++) {
      await expect(f.verify("000000")).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    }
    expect((await f.read())?.status).toBe(OtpStatus.LOCKED);
    await expect(consume(f)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
  });

  it("rejects consumption at the exact proof expiry independently of parent expiry", async () => {
    const f = await seed();
    await f.verify();
    const expiry = (await f.read())?.proofExpiresAt;
    if (!expiry) throw new Error("Missing proof expiry");
    expect(expiry.getTime()).toBeLessThan(f.authorization.authorizationExpiresAt.getTime());
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(expiry);
    await expect(consume(f)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect((await f.read())?.consumedAt).toBeNull();
  });

  it("rolls proof and protected write back together when the business operation fails", async () => {
    const f = await seed();
    await f.verify();
    await expect(transactions.execute(async (context) => {
      await proofs.consumeRevised(f.reference, f.resolver, context);
      await parents().updateOne({ _id: f.id }, { $inc: { protectedWrites: 1 } }, { session: session(context) });
      throw new Error("synthetic business failure");
    })).rejects.toThrow("synthetic business failure");
    expect((await f.read())?.status).toBe(OtpStatus.VERIFIED);
    expect((await parents().findOne({ _id: f.id }))?.protectedWrites).toBe(0);
    await expect(consume(f)).resolves.toBeUndefined();
  });
});
