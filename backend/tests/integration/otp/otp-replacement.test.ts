import "../../setup/integration-setup.js";

import { createHash } from "node:crypto";
import { mongo, Types } from "mongoose";
import { beforeAll, describe, expect, it } from "vitest";
import { OTP_CONFIG, REVISED_OTP_VERSIONS } from "../../../src/config/otp.config.js";
import { MongoTransactionManager } from "../../../src/infrastructure/database/mongodb/mongo-transaction-manager.js";
import { MongoTransactionContext } from "../../../src/infrastructure/database/mongodb/mongo-transaction-context.js";
import type { RevisedBoundOtpOperation } from "../../../src/modules/otp/application/services/otp-authorization.js";
import { OtpRateLimits } from "../../../src/modules/otp/application/services/otp-rate-limits.js";
import { runOtpTransaction } from "../../../src/modules/otp/application/services/otp-errors.js";
import type { IRevisedOtpChallenge } from "../../../src/modules/otp/domain/entities/otp-challenge.entity.js";
import type { RevisedOtpCandidate, RevisedOtpCondition, RevisedOtpDeliveryCondition, RevisedOtpVerificationCondition } from "../../../src/modules/otp/domain/repositories/otp-challenge.repository.interface.js";
import { OtpChallengeModel } from "../../../src/modules/otp/infrastructure/models/otp-challenge.model.js";
import { OtpRateLimitModel } from "../../../src/modules/otp/infrastructure/models/otp-rate-limit.model.js";
import { OtpChallengeRepository } from "../../../src/modules/otp/infrastructure/repositories/otp-challenge.repository.js";
import { OtpRateLimitRepository } from "../../../src/modules/otp/infrastructure/repositories/otp-rate-limit.repository.js";
import { NodeOtpSecurityService } from "../../../src/modules/otp/infrastructure/services/node-otp-security.service.js";
import { ErrorCode, ErrorMessage, OtpChannel, OtpPurpose, OtpRateLimitScope, OtpRateLimitType, OtpStatus, OtpSubjectType } from "../../../src/shared/constants/enums/index.js";
import { assertTestDatabase } from "../../setup/test-database.js";

const transactions = new MongoTransactionManager();
const repository = new OtpChallengeRepository();
const buckets = new OtpRateLimitRepository();
const security = new NodeOtpSecurityService("a".repeat(64));
const limits = new OtpRateLimits(buckets, security);
const phone = "+919876543210";
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const after = (now: Date, ms: number) => new Date(now.getTime() + ms);

beforeAll(async () => {
  assertTestDatabase();
  await OtpChallengeModel.createIndexes();
  await OtpRateLimitModel.createIndexes();
});

function operation(now: Date, purpose: OtpPurpose.STUDENT_REGISTRATION | OtpPurpose.FORGOT_PASSWORD | OtpPurpose.CHANGE_PHONE_NUMBER = OtpPurpose.STUDENT_REGISTRATION): RevisedBoundOtpOperation {
  const subjectId = new Types.ObjectId().toHexString();
  const common = {
    policyVersion: REVISED_OTP_VERSIONS.POLICY, bindingVersion: REVISED_OTP_VERSIONS.BINDING,
    channel: OtpChannel.SMS as const, subjectId, destination: phone,
    sessionId: new Types.ObjectId().toHexString(), operationBindingRevision: 0,
    authorizationExpiresAt: after(now, OTP_CONFIG.DAILY_SEND_WINDOW_MS), bindingDigest: sha(subjectId), clientIp: "127.0.0.1",
  };
  if (purpose === OtpPurpose.STUDENT_REGISTRATION) return { ...common, purpose, subjectType: OtpSubjectType.REGISTRATION_DRAFT, accountId: null, securityVersion: null };
  if (purpose === OtpPurpose.FORGOT_PASSWORD) return { ...common, purpose, subjectType: OtpSubjectType.PASSWORD_RECOVERY_SESSION, accountId: new Types.ObjectId().toHexString(), securityVersion: 1 };
  return { ...common, purpose, subjectType: OtpSubjectType.PROFILE_CHANGE_REQUEST, accountId: new Types.ObjectId().toHexString(), securityVersion: 1 };
}

function candidate(generation: number, label: string): RevisedOtpCandidate {
  return { generation, requestIdDigest: sha(`request:${label}`), dispatchOwnerDigest: sha(`owner:${label}`), otpHash: sha(`code:${label}`) };
}

function condition(challenge: IRevisedOtpChallenge, now: Date): RevisedOtpCondition {
  const common = {
    id: challenge.id, channel: challenge.channel, subjectId: challenge.subjectId,
    destination: challenge.destination, bindingDigest: challenge.bindingDigest,
    policyVersion: challenge.policyVersion, bindingVersion: challenge.bindingVersion,
    operationBindingRevision: challenge.operationBindingRevision, authorizationExpiresAt: challenge.authorizationExpiresAt,
    expectedRevision: challenge.revision, expectedGeneration: challenge.generation, now,
  };
  if (challenge.purpose === OtpPurpose.STUDENT_REGISTRATION) {
    return { ...common, purpose: challenge.purpose, subjectType: challenge.subjectType };
  }
  if (challenge.purpose === OtpPurpose.FORGOT_PASSWORD) {
    return { ...common, purpose: challenge.purpose, subjectType: challenge.subjectType };
  }
  return { ...common, purpose: challenge.purpose, subjectType: challenge.subjectType };
}

function delivery(challenge: IRevisedOtpChallenge, now: Date): RevisedOtpDeliveryCondition {
  if (!challenge.pendingDelivery) throw new Error("Test requires a pending candidate");
  return { ...condition(challenge, now), candidateGeneration: challenge.pendingDelivery.generation,
    requestIdDigest: challenge.pendingDelivery.requestIdDigest, dispatchOwnerDigest: challenge.pendingDelivery.dispatchOwnerDigest };
}

function verification(challenge: IRevisedOtpChallenge, now: Date): RevisedOtpVerificationCondition {
  if (!challenge.otpHash) throw new Error("Test requires an active code digest");
  return { ...condition(challenge, now), expectedOtpHash: challenge.otpHash, expectedFailedAttempts: challenge.failedAttempts };
}

function initial(bound: RevisedBoundOtpOperation, now: Date, label = "initial") {
  const id = new Types.ObjectId().toHexString();
  return runOtpTransaction(transactions, (context) => limits.reserveRevisedCandidate(bound, now, context,
    (tx) => repository.reserveInitial(bound, id, candidate(1, label), now, tx)));
}

async function promote(challenge: IRevisedOtpChallenge, now: Date): Promise<IRevisedOtpChallenge> {
  const result = await transactions.execute((context) => repository.promoteCandidate(delivery(challenge, now), "synthetic-provider-id", context));
  if (!result) throw new Error("Expected test candidate promotion");
  return result;
}

function replacement(bound: RevisedBoundOtpOperation, challenge: IRevisedOtpChallenge, now: Date, label = "replacement") {
  return runOtpTransaction(transactions, (context) => limits.reserveRevisedCandidate(bound, now, context,
    (tx) => repository.reserveReplacement(condition(challenge, now), candidate(challenge.nextGeneration, label), tx)));
}

async function fixture() {
  const now = new Date();
  const bound = operation(now);
  const first = await initial(bound, now);
  const active = await promote(first, after(now, 1));
  const replacementTime = after(now, OTP_CONFIG.RESEND_COOLDOWN_MS);
  const pending = await replacement(bound, active, replacementTime);
  return { now, bound, active, pending, replacementTime };
}

function hourCount() {
  return transactions.execute(async (context) => (await buckets.findByScope({
    scopeType: OtpRateLimitScope.DESTINATION, scopeKey: security.hashRateLimitScope(OtpRateLimitScope.DESTINATION, phone),
    limitType: OtpRateLimitType.HOURLY_SEND,
  }, context))?.eventTimestamps.length ?? 0);
}

async function rateContextFixture() {
  assertTestDatabase();
  const now = new Date();
  const key = { scopeType: OtpRateLimitScope.DESTINATION, scopeKey: sha("context-existing"), limitType: OtpRateLimitType.HOURLY_SEND };
  const missing = { ...key, scopeKey: sha("context-missing") };
  const state = { eventTimestamps: [now], cycleSendCount: 0, nextAllowedAt: null, blockedUntil: null,
    purgeAt: after(now, OTP_CONFIG.HOURLY_SEND_WINDOW_MS) };
  await transactions.execute(async (context) => {
    expect(await buckets.compareAndSet(key, null, state, context)).toBe(true);
  });
  const original = await transactions.execute((context) => buckets.findByScope(key, context));
  if (!original) throw new Error("Missing rate context fixture");
  const changed = { ...state, eventTimestamps: [now, after(now, 1)] };
  return {
    async reject(contextArguments: unknown[]) {
      // Reflect.apply deliberately exercises invalid runtime arguments without weakening the interface.
      const read: unknown = Reflect.apply(buckets.findByScope, buckets, [key, ...contextArguments]);
      await expect(read).rejects.toThrow(ErrorMessage.INVALID_REQUEST);
      const insert: unknown = Reflect.apply(buckets.compareAndSet, buckets, [missing, null, state, ...contextArguments]);
      await expect(insert).rejects.toThrow(ErrorMessage.INVALID_REQUEST);
      const update: unknown = Reflect.apply(buckets.compareAndSet, buckets, [key, original, changed, ...contextArguments]);
      await expect(update).rejects.toThrow(ErrorMessage.INVALID_REQUEST);
    },
    async unchanged() {
      await transactions.execute(async (context) => {
        expect(await buckets.findByScope(key, context)).toEqual(original);
        expect(await buckets.findByScope(missing, context)).toBeNull();
      });
    },
  };
}

describe("mandatory rate-limit transaction context", () => {
  it.each([
    { label: "omitted", args: [] },
    { label: "undefined", args: [undefined] },
    { label: "null", args: [null] },
    { label: "incompatible", args: [{ transactionId: "incompatible" }] },
    { label: "forged prototype", args: [Object.create(MongoTransactionContext.prototype)] },
  ])("rejects $label context on reads, inserts and updates", async ({ args }) => {
    const f = await rateContextFixture();
    await f.reject(args);
    await f.unchanged();
  });

  it("rejects a context outside its active transaction scope", async () => {
    const f = await rateContextFixture();
    const session = await OtpRateLimitModel.db.startSession();
    try {
      session.startTransaction();
      await f.reject([new MongoTransactionContext(session, OtpRateLimitModel.db)]);
    } finally {
      await session.endSession();
    }
    await f.unchanged();
  });

  it("rejects a context whose session is no longer in a transaction", async () => {
    const f = await rateContextFixture();
    const session = await OtpRateLimitModel.db.startSession();
    try {
      session.startTransaction();
      await new MongoTransactionContext(session, OtpRateLimitModel.db).run(async (context) => {
        await session.abortTransaction();
        await f.reject([context]);
      });
    } finally {
      await session.endSession();
    }
    await f.unchanged();
  });

  it("rejects an ended session even inside its original scope", async () => {
    const f = await rateContextFixture();
    const session = await OtpRateLimitModel.db.startSession();
    try {
      session.startTransaction();
      await new MongoTransactionContext(session, OtpRateLimitModel.db).run(async (context) => {
        await session.endSession();
        await f.reject([context]);
      });
    } finally {
      await session.endSession();
    }
    await f.unchanged();
  });

  it("rejects a session owned by another MongoDB client before persistence", async () => {
    const f = await rateContextFixture();
    // This client is never connected. The URI names only the guarded test database.
    const client = new mongo.MongoClient("mongodb://127.0.0.1:27017/driveflow_test");
    const session = client.startSession();
    try {
      session.startTransaction();
      await new MongoTransactionContext(session, OtpRateLimitModel.db).run((context) => f.reject([context]));
    } finally {
      await session.endSession();
      await client.close();
    }
    await f.unchanged();
  });
});

describe("revised OTP MongoDB persistence (isolated test database)", () => {
  it("preserves legacy indexes and enforces revised operation uniqueness", async () => {
    assertTestDatabase();
    const indexes = await OtpChallengeModel.collection.indexes();
    expect(indexes).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "uq_otp_live_challenge_channel", unique: true }),
      expect.objectContaining({ name: "ttl_otp_challenges", expireAfterSeconds: 0 }),
      expect.objectContaining({ name: "uq_otp_operation_binding_v2", unique: true, partialFilterExpression: { policyVersion: 2 } }),
    ]));
    const now = new Date();
    const bound = operation(now);
    const first = await initial(bound, now);
    await transactions.execute((context) => repository.invalidateRevised(condition(first, after(now, 1)), context));
    await expect(initial(bound, after(now, 60_000), "duplicate")).rejects.toMatchObject({ errorCode: ErrorCode.OTP_CONFLICT });
    expect(await hourCount()).toBe(1);
    expect(await OtpChallengeModel.countDocuments()).toBe(1);
  });

  it("maintains legacy reads and prevents legacy writes against revised records", async () => {
    const now = new Date();
    const bound = operation(now);
    const revised = await initial(bound, now);
    const legacy = await repository.create({
      id: new Types.ObjectId().toHexString(), subjectId: bound.subjectId, subjectType: OtpSubjectType.REGISTRATION_DRAFT,
      purpose: OtpPurpose.STUDENT_ACCOUNT_ACTIVATION, channel: OtpChannel.SMS, destination: phone,
      bindingDigest: sha("legacy"), otpHash: sha("legacy-code"),
      deliveryExpiresAt: after(now, 30_000), expiresAt: after(now, 30_000), purgeAt: after(now, 86_400_000),
    });
    expect((await repository.findById(legacy.id))?.policyVersion).toBeUndefined();
    expect(await repository.findById(revised.id)).toBeNull();
    expect(await repository.recordDeliveryFailed(revised.id, now, after(now, 86_400_000))).toBeNull();
    expect((await transactions.execute((context) => repository.findRevisedByBinding(bound, context)))?.pendingDelivery).toEqual(revised.pendingDelivery);
  });

  it("reserves one concurrent initial candidate and rolls back the losing rate budget", async () => {
    const now = new Date();
    const bound = operation(now);
    const outcomes = await Promise.allSettled([initial(bound, now, "a"), initial(bound, now, "b")]);
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect(await hourCount()).toBe(1);
    expect(await OtpChallengeModel.countDocuments()).toBe(1);
  });

  it("rejects duplicate and concurrent replacement reservations without charging their budgets", async () => {
    const now = new Date();
    const bound = operation(now);
    const active = await promote(await initial(bound, now), after(now, 1));
    const next = after(now, OTP_CONFIG.RESEND_COOLDOWN_MS);
    const outcomes = await Promise.allSettled([replacement(bound, active, next, "a"), replacement(bound, active, next, "b")]);
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect(await hourCount()).toBe(2);
    const pending = await transactions.execute((context) => repository.findRevisedByBinding(bound, context));
    expect(pending?.issueHistory).toHaveLength(2);
    if (!pending?.pendingDelivery) throw new Error("Missing winning reservation");
    const winningLabel = pending.pendingDelivery.requestIdDigest === candidate(2, "a").requestIdDigest ? "a" : "b";
    const promoted = await promote(pending, after(next, 1));
    await expect(replacement(bound, promoted, after(next, OTP_CONFIG.RESEND_COOLDOWN_MS), winningLabel))
      .rejects.toMatchObject({ errorCode: ErrorCode.OTP_CONFLICT });
    expect(await hourCount()).toBe(2);
  });

  it("requires exact dispatch ownership and activates only the reserved generation", async () => {
    const f = await fixture();
    const now = after(f.replacementTime, 1);
    const wrongOwner = { ...delivery(f.pending, now), dispatchOwnerDigest: sha("wrong-owner") };
    expect(await transactions.execute((context) => repository.promoteCandidate(wrongOwner, null, context))).toBeNull();
    const wrongRevision = { ...delivery(f.pending, now), operationBindingRevision: f.pending.operationBindingRevision + 1 };
    expect(await transactions.execute((context) => repository.promoteCandidate(wrongRevision, null, context))).toBeNull();
    const extendedAuthorization = { ...delivery(f.pending, now), authorizationExpiresAt: after(f.pending.authorizationExpiresAt, 1) };
    expect(await transactions.execute((context) => repository.promoteCandidate(extendedAuthorization, null, context))).toBeNull();
    const promoted = await promote(f.pending, now);
    expect(promoted.generation).toBe(2);
    expect(promoted.otpHash).toBe(candidate(2, "replacement").otpHash);
    expect(promoted.pendingDelivery).toBeNull();
    expect(promoted.authorizationExpiresAt).toEqual(f.active.authorizationExpiresAt);
    expect(await transactions.execute((context) => repository.markRevisedVerified(verification(f.active, now), context))).toBeNull();
  });

  it.each(["failed", "uncertain"] as const)("preserves previous code, attempts and expiry after %s replacement", async (outcome) => {
    const f = await fixture();
    const now = after(f.replacementTime, 1);
    const result = await transactions.execute((context) => repository.settleCandidateFailure(delivery(f.pending, now), outcome, context));
    expect(result).toMatchObject({ status: OtpStatus.ACTIVE, generation: f.active.generation, otpHash: f.active.otpHash,
      expiresAt: f.active.expiresAt, failedAttempts: f.active.failedAttempts, pendingDelivery: null, nextGeneration: 3 });
    expect(result?.issueHistory[1].outcome).toBe(outcome);
    expect(await hourCount()).toBe(2);
    expect(await transactions.execute((context) => repository.promoteCandidate(delivery(f.pending, now), null, context))).toBeNull();
  });

  it("never reuses a failed generation and rejects its late owner against a newer reservation", async () => {
    const f = await fixture();
    const failed = await transactions.execute((context) => repository.settleCandidateFailure(
      delivery(f.pending, after(f.replacementTime, 1)), "failed", context));
    if (!failed) throw new Error("Missing failed candidate state");
    const retryTime = after(f.replacementTime, OTP_CONFIG.RESEND_COOLDOWN_MS);
    const newer = await replacement(f.bound, failed, retryTime, "third");
    expect(newer.pendingDelivery?.generation).toBe(3);
    const late = { ...delivery(f.pending, after(retryTime, 1)), expectedRevision: newer.revision };
    expect(await transactions.execute((context) => repository.promoteCandidate(late, null, context))).toBeNull();
    const promoted = await promote(newer, after(retryTime, 1));
    expect(promoted.generation).toBe(3);
    expect(promoted.nextGeneration).toBe(4);
    expect(promoted.issueHistory.map((entry) => entry.outcome)).toEqual(["accepted", "failed", "accepted"]);
  });

  it("retains pending ownership during a non-locking incorrect attempt", async () => {
    const f = await fixture();
    const now = after(f.replacementTime, 1);
    const updated = await transactions.execute((context) => repository.recordRevisedFailedAttempt(verification(f.pending, now), context));
    expect(updated?.failedAttempts).toBe(1);
    expect(updated?.pendingDelivery).toEqual(f.pending.pendingDelivery);
    expect(await transactions.execute((context) => repository.promoteCandidate(delivery(f.pending, now), null, context))).toBeNull();
    if (!updated) throw new Error("Missing attempt update");
    const promoted = await promote(updated, after(now, 1));
    expect(promoted.failedAttempts).toBe(0);
    expect(promoted.generation).toBe(2);
  });

  it("cancels pending replacement on verification and prevents reopening a consumed operation", async () => {
    const f = await fixture();
    const now = after(f.replacementTime, 1);
    const proof = await transactions.execute((context) => repository.markRevisedVerified(verification(f.pending, now), context));
    expect(proof?.pendingDelivery).toBeNull();
    expect(proof?.issueHistory[1].outcome).toBe("invalidated");
    expect(await transactions.execute((context) => repository.promoteCandidate(delivery(f.pending, now), null, context))).toBeNull();
    if (!proof) throw new Error("Missing proof");
    const consumed = await transactions.execute((context) => repository.consumeRevisedProof(condition(proof, now), context));
    expect(consumed?.status).toBe(OtpStatus.CONSUMED);
    expect(await transactions.execute((context) => repository.consumeRevisedProof(condition(proof, now), context))).toBeNull();
    if (!consumed) throw new Error("Missing consumed state");
    expect(await transactions.execute((context) => repository.reserveReplacement(condition(consumed, now), candidate(3, "reopen"), context))).toBeNull();
  });

  it("cancels the pending replacement when the current generation locks", async () => {
    const f = await fixture();
    const now = after(f.replacementTime, 1);
    let challenge = f.pending;
    for (let attempt = 0; attempt < OTP_CONFIG.MAX_INCORRECT_ATTEMPTS_PER_CHALLENGE; attempt++) {
      const next = await transactions.execute((context) => repository.recordRevisedFailedAttempt(verification(challenge, now), context));
      if (!next) throw new Error("Missing attempt update");
      challenge = next;
    }
    expect(challenge).toMatchObject({ status: OtpStatus.LOCKED, pendingDelivery: null, otpHash: null });
    expect(await transactions.execute((context) => repository.promoteCandidate(delivery(f.pending, now), null, context))).toBeNull();
  });

  it("invalidates an expired pending delivery without discarding a valid previous code", async () => {
    const f = await fixture();
    if (!f.pending.pendingDelivery) throw new Error("Missing replacement");
    const deadline = f.pending.pendingDelivery.deliveryExpiresAt;
    expect(await transactions.execute((context) => repository.promoteCandidate(delivery(f.pending, deadline), null, context))).toBeNull();
    const result = await transactions.execute((context) => repository.expireRevised(condition(f.pending, deadline), context));
    expect(result).toMatchObject({ status: OtpStatus.ACTIVE, pendingDelivery: null, otpHash: f.active.otpHash, expiresAt: f.active.expiresAt });
    expect(result?.issueHistory[1].outcome).toBe("uncertain");
  });

  it("does not activate or redispatch an initial reservation with uncertain delivery", async () => {
    const now = new Date();
    const bound = operation(now);
    const pending = await initial(bound, now);
    const uncertain = await transactions.execute((context) => repository.expireRevised(
      condition(pending, after(now, OTP_CONFIG.PENDING_DELIVERY_TIMEOUT_MS)), context));
    expect(uncertain).toMatchObject({ status: OtpStatus.DELIVERY_UNCERTAIN, generation: 0, pendingDelivery: null, otpHash: null });
    expect(await transactions.execute((context) => repository.promoteCandidate(delivery(pending, after(now, 1)), null, context))).toBeNull();
    if (!uncertain) throw new Error("Missing uncertain delivery state");
    await expect(replacement(bound, uncertain, after(now, OTP_CONFIG.RESEND_COOLDOWN_MS), "initial"))
      .rejects.toMatchObject({ errorCode: ErrorCode.OTP_CONFLICT });
    expect(await hourCount()).toBe(1);
  });

  it("rejects additional reservations when the retained request history is full", async () => {
    const now = new Date();
    const bound = operation(now);
    const active = await promote(await initial(bound, now), after(now, 1));
    const history = [...active.issueHistory];
    for (let generation = 2; generation <= OTP_CONFIG.MAX_ISSUE_HISTORY_ENTRIES; generation++) {
      history.push({ generation, requestIdDigest: sha(`retained-${generation}`), outcome: "failed", occurredAt: now });
    }
    // Construct the boundary state directly in the guarded test database; production
    // reservation methods never permit arbitrary history replacement or deletion.
    assertTestDatabase();
    await OtpChallengeModel.updateOne({ _id: active.id }, { $set: { issueHistory: history, nextGeneration: history.length + 1 } }, { runValidators: true });
    const full = await transactions.execute((context) => repository.findRevisedByBinding(bound, context));
    if (!full) throw new Error("Missing full history fixture");
    await expect(replacement(bound, full, after(now, OTP_CONFIG.RESEND_COOLDOWN_MS), "extra"))
      .rejects.toMatchObject({ errorCode: ErrorCode.OTP_CONFLICT });
    const retained = await transactions.execute((context) => repository.findRevisedByBinding(bound, context));
    expect(retained?.issueHistory).toEqual(full.issueHistory);
    expect(await hourCount()).toBe(1);
  });

  it("bounds validity to the original authorization and prevents promotion after revocation", async () => {
    const now = new Date();
    const bound = { ...operation(now), authorizationExpiresAt: after(now, 10_000) };
    const pending = await initial(bound, now);
    expect(pending.pendingDelivery?.deliveryExpiresAt).toEqual(bound.authorizationExpiresAt);
    const active = await promote(pending, after(now, 1));
    expect(active.expiresAt).toEqual(bound.authorizationExpiresAt);
    const proof = await transactions.execute((context) => repository.markRevisedVerified(verification(active, after(now, 2)), context));
    expect(proof?.proofExpiresAt).toEqual(bound.authorizationExpiresAt);
    if (!proof) throw new Error("Missing proof");
    expect(await transactions.execute((context) => repository.consumeRevisedProof(condition(proof, bound.authorizationExpiresAt), context))).toBeNull();
    const revoked = await transactions.execute((context) => repository.invalidateRevised(condition(proof, bound.authorizationExpiresAt), context));
    expect(revoked?.status).toBe(OtpStatus.INVALIDATED);
    expect(await transactions.execute((context) => repository.promoteCandidate(delivery(pending, after(now, 3)), null, context))).toBeNull();
  });

  it("revokes a pending replacement and rejects late promotion even after re-reading its revision", async () => {
    const f = await fixture();
    const now = after(f.replacementTime, 1);
    const pendingCondition = delivery(f.pending, now);
    const revoked = await transactions.execute((context) => repository.invalidateRevised(condition(f.pending, now), context));
    expect(revoked).toMatchObject({ status: OtpStatus.INVALIDATED, pendingDelivery: null, otpHash: null });
    if (!revoked) throw new Error("Missing invalidated state");
    expect(await transactions.execute((context) => repository.promoteCandidate({ ...pendingCondition, expectedRevision: revoked.revision }, null, context))).toBeNull();
    expect(await transactions.execute((context) => repository.reserveReplacement(condition(revoked, now), candidate(3, "revoked"), context))).toBeNull();
  });

  it("shares a committed rolling phone budget across all three purposes", async () => {
    const now = new Date();
    const purposes = [OtpPurpose.STUDENT_REGISTRATION, OtpPurpose.FORGOT_PASSWORD, OtpPurpose.CHANGE_PHONE_NUMBER] as const;
    for (let i = 0; i < 5; i++) {
      await initial(operation(now, purposes[i % purposes.length]), after(now, i * 60_000), `send-${i}`);
    }
    const sixth = operation(now, OtpPurpose.CHANGE_PHONE_NUMBER);
    await expect(initial(sixth, after(now, OTP_CONFIG.HOURLY_SEND_WINDOW_MS - 1), "sixth"))
      .rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
    expect(await hourCount()).toBe(5);
    await initial(sixth, after(now, OTP_CONFIG.HOURLY_SEND_WINDOW_MS), "sixth");
    expect(await hourCount()).toBe(5);
  });

  it("rolls back both candidate and rate limits when the enclosing transaction aborts", async () => {
    const now = new Date();
    const bound = operation(now);
    await expect(transactions.execute(async (context) => {
      await limits.reserveRevisedCandidate(bound, now, context,
        (tx) => repository.reserveInitial(bound, new Types.ObjectId().toHexString(), candidate(1, "rollback"), now, tx));
      throw new Error("synthetic rollback");
    })).rejects.toThrow("synthetic rollback");
    expect(await OtpChallengeModel.countDocuments()).toBe(0);
    expect(await hourCount()).toBe(0);
  });
});
