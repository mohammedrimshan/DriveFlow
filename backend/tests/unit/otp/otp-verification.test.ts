import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OTP_CONFIG, REVISED_OTP_VERSIONS } from "../../../src/config/otp.config.js";
import {
  normalizeTrustedOtpIp, resolveRevisedOtpOperation, type RevisedOtpAuthorization, type RevisedBoundOtpOperation,
  type ResolveRevisedOtpAuthorization,
} from "../../../src/modules/otp/application/services/otp-authorization.js";
import { OtpProofConsumptionService } from "../../../src/modules/otp/application/services/otp-proof-consumption.service.js";
import { OtpRateLimits } from "../../../src/modules/otp/application/services/otp-rate-limits.js";
import { VerifyOtpUseCase } from "../../../src/modules/otp/application/use-cases/verify-otp.use-case.js";
import type { IRevisedOtpChallenge } from "../../../src/modules/otp/domain/entities/otp-challenge.entity.js";
import type { IOtpRateLimitRepository } from "../../../src/modules/otp/domain/repositories/otp-rate-limit.repository.interface.js";
import { OtpChallengeRepository } from "../../../src/modules/otp/infrastructure/repositories/otp-challenge.repository.js";
import { NodeOtpSecurityService } from "../../../src/modules/otp/infrastructure/services/node-otp-security.service.js";
import { ErrorCode, OtpChannel, OtpPurpose, OtpRateLimitScope, OtpRateLimitType, OtpStatus, OtpSubjectType } from "../../../src/shared/constants/enums/index.js";
import type { ITransactionManager } from "../../../src/shared/interfaces/transaction-manager.interface.js";

const secret = "ab".repeat(32); // Synthetic test key.
const security = new NodeOtpSecurityService(secret);
const context = { transactionId: "unit-test" };
const challengeId = "a".repeat(24);
const otp = "123456";
const start = new Date("2026-01-01T00:00:00Z");
const deadline = new Date(start.getTime() + 3_600_000);

function authorization(): Extract<RevisedOtpAuthorization, { purpose: OtpPurpose.FORGOT_PASSWORD }> {
  return {
    policyVersion: REVISED_OTP_VERSIONS.POLICY, bindingVersion: REVISED_OTP_VERSIONS.BINDING,
    channel: OtpChannel.SMS, purpose: OtpPurpose.FORGOT_PASSWORD, subjectType: OtpSubjectType.PASSWORD_RECOVERY_SESSION,
    subjectId: "b".repeat(24), destination: "+919876543210", accountId: "c".repeat(24), securityVersion: 1,
    sessionId: "test-recovery-session", operationBindingRevision: 0, authorizationExpiresAt: deadline, clientIp: "127.0.0.1",
  };
}

function bound(authorized: RevisedOtpAuthorization = authorization()): RevisedBoundOtpOperation {
  return { ...authorized, bindingDigest: security.hashRevisedOperationBinding(authorized) };
}

function hashContext(operation = bound(), generation = 1) {
  return { ...operation, challengeId, generation };
}

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("versioned OTP cryptography", () => {
  it("preserves exact legacy code and operation digest serialization", () => {
    const identity = { channel: OtpChannel.SMS, purpose: OtpPurpose.STAFF_ASSISTED_ACTIVATION,
      subjectType: OtpSubjectType.REGISTRATION_DRAFT, subjectId: challengeId, destination: "+919876543210" };
    const parts = [identity.purpose, identity.channel, identity.subjectType, identity.subjectId, identity.destination];
    const expected = (values: string[]) => createHmac("sha256", Buffer.from(secret, "hex")).update(JSON.stringify(values)).digest("hex");
    expect(security.hashOperationBinding(identity, ["revision", "1"])).toBe(expected(["otp-operation:v2", ...parts, "revision", "1"]));
    const codeHash = expected(["otp-code:v2", challengeId, ...parts, otp]);
    expect(security.hashOtp(otp, { ...identity, challengeId })).toBe(codeHash);
    expect(security.verifyOtp(otp, { ...identity, challengeId }, codeHash)).toBe(true);
  });

  it("uses separate revised domains and binds the generation and challenge", () => {
    const current = hashContext();
    const digest = security.hashRevisedOtp(otp, current);
    expect(security.hashOtp(otp, current)).not.toBe(digest);
    expect(security.hashOperationBinding(current, ["revision", "0"])).not.toBe(current.bindingDigest);
    expect(security.verifyRevisedOtp(otp, current, digest)).toBe(true);
    expect(security.verifyRevisedOtp(otp, { ...current, generation: 2 }, digest)).toBe(false);
    expect(security.verifyRevisedOtp(otp, { ...current, challengeId: "d".repeat(24) }, digest)).toBe(false);
    expect(security.verifyRevisedOtp("000000", current, digest)).toBe(false);
    expect(security.verifyRevisedOtp("bad", current, digest)).toBe(false);
    expect(security.verifyRevisedOtp(otp, current, null)).toBe(false);
    expect(security.verifyRevisedOtp(otp, current, "invalid-digest")).toBe(false);
  });

  it("serializes revised registration bindings with explicit null account and security version", () => {
    const registration: RevisedOtpAuthorization = { ...authorization(), purpose: OtpPurpose.STUDENT_REGISTRATION,
      subjectType: OtpSubjectType.REGISTRATION_DRAFT, accountId: null, securityVersion: null };
    const parts = [registration.purpose, registration.channel, registration.subjectType, registration.subjectId, registration.destination];
    const hmac = (values: (string | number | null)[]) => createHmac("sha256", Buffer.from(secret, "hex")).update(JSON.stringify(values)).digest("hex");
    const bindingDigest = hmac(["otp-operation:v3", ...parts, registration.sessionId, null, null, registration.operationBindingRevision, deadline.toISOString()]);
    expect(security.hashRevisedOperationBinding(registration)).toBe(bindingDigest);
    expect(security.hashRevisedOtp(otp, { ...registration, bindingDigest, challengeId, generation: 1 }))
      .toBe(hmac(["otp-code:v3", challengeId, 1, ...parts, bindingDigest, otp]));
  });

  it("binds all authoritative identity fields and excludes network IP", () => {
    const original = authorization();
    const digest = security.hashRevisedOperationBinding(original);
    const mutations: RevisedOtpAuthorization[] = [
      { ...original, purpose: OtpPurpose.CHANGE_PHONE_NUMBER, subjectType: OtpSubjectType.PROFILE_CHANGE_REQUEST },
      { ...original, subjectId: "d".repeat(24) }, { ...original, accountId: "e".repeat(24) },
      { ...original, sessionId: "different-session" }, { ...original, destination: "+919876543211" },
      { ...original, securityVersion: 2 }, { ...original, operationBindingRevision: 1 },
      { ...original, authorizationExpiresAt: new Date(deadline.getTime() + 1) },
    ];
    for (const changed of mutations) {
      const changedContext = hashContext(bound(changed));
      expect(changedContext.bindingDigest).not.toBe(digest);
      expect(security.verifyRevisedOtp(otp, changedContext, security.hashRevisedOtp(otp, hashContext()))).toBe(false);
    }
    const differentIp = { ...original, clientIp: "127.0.0.2" };
    expect(security.hashRevisedOperationBinding(differentIp)).toBe(digest);
  });

  it("rejects a numeric collision using the currently active generation", () => {
    const current = hashContext(bound(), 4);
    const generate = vi.spyOn(security, "generateOtp").mockReturnValueOnce(otp).mockReturnValueOnce("654321");
    expect(security.generateReplacementOtp(current, security.hashRevisedOtp(otp, current))).toBe("654321");
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("fails closed after bounded replacement collision retries", () => {
    const current = hashContext();
    const generate = vi.spyOn(security, "generateOtp").mockReturnValue(otp);
    expect(() => security.generateReplacementOtp(current, security.hashRevisedOtp(otp, current))).toThrow();
    expect(generate).toHaveBeenCalledTimes(10);
    expect(() => security.generateReplacementOtp(current, `${security.hashRevisedOtp(otp, current)}\n`)).toThrow();
    expect(generate).toHaveBeenCalledTimes(10);
  });
});

describe("authoritative revised authorization", () => {
  it("normalizes canonical phone and trusted IP without changing the binding", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(start);
    const result = await resolveRevisedOtpOperation(async () => ({ ...authorization(), destination: "9876543210", clientIp: "::ffff:127.0.0.1" }), security, context);
    expect(result.destination).toBe(authorization().destination);
    expect(result.clientIp).toBe("127.0.0.1");
    expect(result.bindingDigest).toBe(bound().bindingDigest);
    expect(normalizeTrustedOtpIp("2001:0db8:0:0:0:0:0:1")).toBe("2001:db8::1");
  });

  it.each(["", "forwarded.example", "127.0.0.1, 127.0.0.2", "fe80::1%eth0"])("rejects invalid trusted IP context %s", async (clientIp) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(start);
    await expect(resolveRevisedOtpOperation(async () => ({ ...authorization(), clientIp }), security, context))
      .rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
  });

  it("rejects revoked and expired authorization at the exact deadline", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(deadline);
    await expect(resolveRevisedOtpOperation(async () => null, security, context)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    await expect(resolveRevisedOtpOperation(async () => authorization(), security, context)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
  });

  it("rejects incompatible runtime purpose, subject and binding versions", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(start);
    // @ts-expect-error Deliberately bypass the compile-time subject discrimination.
    await expect(resolveRevisedOtpOperation(async () => ({ ...authorization(), subjectType: OtpSubjectType.USER }), security, context))
      .rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    // @ts-expect-error Deliberately exercise an incompatible persisted-format binding version.
    await expect(resolveRevisedOtpOperation(async () => ({ ...authorization(), bindingVersion: 2 }), security, context))
      .rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    // @ts-expect-error Deliberately exercise an incompatible lifecycle version.
    await expect(resolveRevisedOtpOperation(async () => ({ ...authorization(), policyVersion: 1 }), security, context))
      .rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
  });
});

type Bucket = NonNullable<Awaited<ReturnType<IOtpRateLimitRepository["findByScope"]>>>;

function fixture() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(start);
  const operation = bound();
  const rows = new Map<string, Bucket>();
  const keyOf = (key: Parameters<IOtpRateLimitRepository["findByScope"]>[0]) => JSON.stringify([key.scopeType, key.scopeKey, key.limitType]);
  const buckets: IOtpRateLimitRepository = {
    async findByScope(key) { return rows.get(keyOf(key)) ?? null; },
    async compareAndSet(key, expected, next) {
      if ((rows.get(keyOf(key)) ?? null) !== expected) return false;
      rows.set(keyOf(key), { ...key, ...next, id: challengeId, createdAt: start, updatedAt: start });
      return true;
    },
  };
  const limits = new OtpRateLimits(buckets, security);
  const repository = new OtpChallengeRepository();
  let row: IRevisedOtpChallenge = {
    ...operation, id: challengeId, generation: 1, nextGeneration: 2, revision: 2, status: OtpStatus.ACTIVE,
    otpHash: security.hashRevisedOtp(otp, hashContext()), failedAttempts: 0, deliveryInformation: null,
    pendingDelivery: null, issueHistory: [{ generation: 1, requestIdDigest: "a".repeat(64), outcome: "accepted", occurredAt: start }],
    deliveryExpiresAt: start, expiresAt: new Date(start.getTime() + OTP_CONFIG.VALIDITY_MS),
    verifiedAt: null, proofExpiresAt: null, consumedAt: null,
    purgeAt: new Date(deadline.getTime() + OTP_CONFIG.METADATA_RETENTION_MS), createdAt: start, updatedAt: start,
  };
  vi.spyOn(repository, "findRevisedByBinding").mockImplementation(async (binding) => binding.bindingDigest === row.bindingDigest ? row : null);
  const failed = vi.spyOn(repository, "recordRevisedFailedAttempt").mockImplementation(async () => {
    row = { ...row, failedAttempts: row.failedAttempts + 1, revision: row.revision + 1 };
    return row;
  });
  vi.spyOn(repository, "markRevisedVerified").mockImplementation(async (condition) => {
    row = { ...row, status: OtpStatus.VERIFIED, otpHash: null, verifiedAt: condition.now,
      proofExpiresAt: new Date(Math.min(condition.now.getTime() + OTP_CONFIG.PROOF_VALIDITY_MS, deadline.getTime())), revision: row.revision + 1 };
    return row;
  });
  vi.spyOn(repository, "consumeRevisedProof").mockImplementation(async (condition) => {
    row = { ...row, status: OtpStatus.CONSUMED, consumedAt: condition.now, revision: row.revision + 1 };
    return row;
  });
  let retry = false;
  const transactions: ITransactionManager = {
    async execute(operation) {
      const previousRow = structuredClone(row);
      const previousBuckets = new Map(rows);
      const restore = () => { row = structuredClone(previousRow); rows.clear(); for (const [key, value] of previousBuckets) rows.set(key, value); };
      try {
        if (retry) { retry = false; await operation(context); restore(); }
        return await operation(context);
      } catch (error) { restore(); throw error; }
    },
  };
  const verify = new VerifyOtpUseCase(repository, limits, security, transactions, repository);
  const proofs = new OtpProofConsumptionService(repository, security, repository);
  const resolver = vi.fn<ResolveRevisedOtpAuthorization>(async () => authorization());
  const count = (scopeType: OtpRateLimitScope, identity: string) => rows.get(keyOf({ scopeType, scopeKey: security.hashRateLimitScope(scopeType, identity), limitType: OtpRateLimitType.VERIFICATION_FAILURE }))?.eventTimestamps.length ?? 0;
  return { verify, proofs, transactions, resolver, failed, limits, repository, count, row: () => row, retry: () => { retry = true; } };
}

describe("revised verification application policy", () => {
  it("rejects missing or denied resolver and unavailable revised repository", async () => {
    const f = fixture();
    const legacy = new VerifyOtpUseCase(f.repository, f.limits, security, f.transactions);
    await expect(legacy.executeRevised({ challengeId, generation: 1, otp }, f.resolver)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    // @ts-expect-error Deliberately exercise missing runtime resolver input.
    await expect(f.verify.executeRevised({ challengeId, generation: 1, otp })).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    await expect(f.verify.executeRevised({ challengeId, generation: 1, otp }, async () => null)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect(f.failed).not.toHaveBeenCalled();
  });

  it("rejects a stale generation and malformed input without charging the active challenge", async () => {
    const f = fixture();
    for (const generation of [0, 2, -1, 1.5, NaN]) {
      await expect(f.verify.executeRevised({ challengeId, generation, otp }, f.resolver)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    }
    await expect(f.verify.executeRevised({ challengeId, generation: 1, otp: "abc" }, f.resolver)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect(f.failed).not.toHaveBeenCalled();
    expect(f.count(OtpRateLimitScope.DESTINATION, authorization().destination)).toBe(0);
  });

  it("returns only public proof metadata and never renews a verified proof", async () => {
    const f = fixture();
    await expect(f.verify.executeRevised({ challengeId, generation: 1, otp }, f.resolver)).resolves.toEqual({ challengeId, generation: 1, verified: true, proofExpiresIn: 600 });
    const expiry = f.row().proofExpiresAt;
    await expect(f.verify.executeRevised({ challengeId, generation: 1, otp }, f.resolver)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect(f.row().proofExpiresAt).toEqual(expiry);
  });

  it("replays a rolled-back incorrect attempt once and returns the error after commit", async () => {
    const f = fixture();
    f.retry();
    await expect(f.verify.executeRevised({ challengeId, generation: 1, otp: "000000" }, f.resolver)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect(f.resolver).toHaveBeenCalledTimes(2);
    expect(f.row().failedAttempts).toBe(1);
    expect(f.count(OtpRateLimitScope.DESTINATION, authorization().destination)).toBe(1);
    expect(f.count(OtpRateLimitScope.IP_ADDRESS, authorization().clientIp)).toBe(1);
    expect(f.count(OtpRateLimitScope.ACCOUNT, authorization().accountId)).toBe(1);
  });

  it("rejects proof consumption when expiry is reached on a retried transaction", async () => {
    const f = fixture();
    await f.verify.executeRevised({ challengeId, generation: 1, otp }, f.resolver);
    const expiry = f.row().proofExpiresAt;
    if (!expiry) throw new Error("Missing synthetic proof");
    f.retry();
    await expect(f.transactions.execute(async (tx) => {
      await f.proofs.consumeRevised({ challengeId, generation: 1 }, f.resolver, tx);
      vi.setSystemTime(expiry);
    })).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect(f.row().status).toBe(OtpStatus.VERIFIED);
    expect(f.row().consumedAt).toBeNull();
  });
});
