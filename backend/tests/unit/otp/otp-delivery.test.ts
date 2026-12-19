import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OTP_CONFIG, REVISED_OTP_VERSIONS } from "../../../src/config/otp.config.js";
import type { IRevisedOtpDeliveryDTO } from "../../../src/modules/otp/application/dto/otp.dto.js";
import type { RevisedOtpAuthorization, ResolveRevisedOtpAuthorization } from "../../../src/modules/otp/application/services/otp-authorization.js";
import { OtpIssuer } from "../../../src/modules/otp/application/services/otp-issuer.js";
import { OtpRateLimits } from "../../../src/modules/otp/application/services/otp-rate-limits.js";
import { GenerateOtpUseCase } from "../../../src/modules/otp/application/use-cases/generate-otp.use-case.js";
import { ResendOtpUseCase } from "../../../src/modules/otp/application/use-cases/resend-otp.use-case.js";
import type { IRevisedOtpChallenge, IPendingOtpDelivery } from "../../../src/modules/otp/domain/entities/otp-challenge.entity.js";
import type { IOtpRateLimitRepository } from "../../../src/modules/otp/domain/repositories/otp-rate-limit.repository.interface.js";
import type { RevisedOtpCandidate, RevisedOtpCondition, RevisedOtpDeliveryCondition } from "../../../src/modules/otp/domain/repositories/otp-challenge.repository.interface.js";
import type { ISmsDeliveryResult, ISmsOtpMessage } from "../../../src/modules/otp/domain/services/sms.service.interface.js";
import { OtpChallengeRepository } from "../../../src/modules/otp/infrastructure/repositories/otp-challenge.repository.js";
import { NodeOtpSecurityService } from "../../../src/modules/otp/infrastructure/services/node-otp-security.service.js";
import { ErrorCode, OtpChannel, OtpPurpose, OtpRateLimitScope, OtpRateLimitType, OtpStatus, OtpSubjectType } from "../../../src/shared/constants/enums/index.js";
import type { ITransactionManager } from "../../../src/shared/interfaces/transaction-manager.interface.js";

const baseTime = new Date("2026-12-19T00:00:00Z");
const phone = "+919876543210";
const accepted = { outcome: "accepted", providerMessageId: "synthetic-message" } as const;
const failure = { channel: OtpChannel.SMS, delivery: "failed" } as const;
const uncertainty = { channel: OtpChannel.SMS, delivery: "uncertain" } as const;
const after = (now: Date, ms: number) => new Date(now.getTime() + ms);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function reference(result: IRevisedOtpDeliveryDTO) {
  if (result.delivery !== "accepted") throw new Error("Expected a committed test reference");
  return { challengeId: result.challengeId, generation: result.generation };
}

type Bucket = NonNullable<Awaited<ReturnType<IOtpRateLimitRepository["findByScope"]>>>;
type TransactionMode = "commit" | "retry" | "abort" | "ambiguous";

function fixture() {
  vi.useFakeTimers();
  vi.setSystemTime(baseTime);
  const security = new NodeOtpSecurityService("ab".repeat(32));
  const repository = new OtpChallengeRepository();
  const context = { transactionId: "delivery-unit" };
  const authorization: RevisedOtpAuthorization = {
    policyVersion: REVISED_OTP_VERSIONS.POLICY, bindingVersion: REVISED_OTP_VERSIONS.BINDING,
    channel: OtpChannel.SMS, purpose: OtpPurpose.STUDENT_REGISTRATION, subjectType: OtpSubjectType.REGISTRATION_DRAFT,
    subjectId: "a".repeat(24), destination: phone, sessionId: "unit-registration-session", accountId: null, securityVersion: null,
    operationBindingRevision: 0, authorizationExpiresAt: after(baseTime, 3_600_000), clientIp: "127.0.0.1",
  };
  let row: IRevisedOtpChallenge | null = null;
  let buckets = new Map<string, Bucket>();
  let inTransaction = false;
  const modes: TransactionMode[] = [];
  const keyOf = (key: Parameters<IOtpRateLimitRepository["findByScope"]>[0]) => JSON.stringify([key.scopeType, key.scopeKey, key.limitType]);
  const rateRepository: IOtpRateLimitRepository = {
    async findByScope(key, tx) { expect(tx).toBe(context); return buckets.get(keyOf(key)) ?? null; },
    async compareAndSet(key, expected, next, tx) {
      expect(tx).toBe(context);
      if ((buckets.get(keyOf(key)) ?? null) !== expected) return false;
      buckets.set(keyOf(key), { ...key, ...next, id: key.scopeKey, createdAt: baseTime, updatedAt: baseTime });
      return true;
    },
  };
  const transactions: ITransactionManager = {
    async execute(operation) {
      expect(inTransaction).toBe(false);
      const mode = modes.shift() ?? "commit";
      const savedRow = structuredClone(row);
      const savedBuckets = structuredClone(buckets);
      const restore = () => { row = structuredClone(savedRow); buckets = structuredClone(savedBuckets); };
      inTransaction = true;
      try {
        if (mode === "retry") { await operation(context); restore(); }
        const result = await operation(context);
        if (mode === "abort") throw new Error("synthetic rollback");
        if (mode === "ambiguous") throw new Error("synthetic unconfirmed commit");
        return result;
      } catch (error) {
        if (mode !== "ambiguous") restore();
        throw error;
      } finally { inTransaction = false; }
    },
  };
  const pending = (candidate: RevisedOtpCandidate, now: Date): IPendingOtpDelivery => ({ ...candidate, reservedAt: now,
    deliveryExpiresAt: new Date(Math.min(now.getTime() + OTP_CONFIG.PENDING_DELIVERY_TIMEOUT_MS, authorization.authorizationExpiresAt.getTime())) });
  const current = (condition: RevisedOtpCondition) => row && row.id === condition.id && row.revision === condition.expectedRevision &&
    row.generation === condition.expectedGeneration && row.bindingDigest === condition.bindingDigest ? row : null;
  const owned = (condition: RevisedOtpDeliveryCondition) => {
    const challenge = current(condition);
    const candidate = challenge?.pendingDelivery;
    return candidate && candidate.generation === condition.candidateGeneration && candidate.requestIdDigest === condition.requestIdDigest &&
      candidate.dispatchOwnerDigest === condition.dispatchOwnerDigest ? challenge : null;
  };
  const settle = (challenge: IRevisedOtpChallenge, outcome: "failed" | "uncertain", now: Date) => {
    const previousActive = challenge.status === OtpStatus.ACTIVE && challenge.expiresAt > now;
    row = { ...challenge, revision: challenge.revision + 1, pendingDelivery: null,
      issueHistory: challenge.issueHistory.map((entry) => entry.outcome === "pending" ? { ...entry, outcome } : entry),
      ...(previousActive ? {} : { otpHash: null, status: challenge.status === OtpStatus.ACTIVE ? OtpStatus.EXPIRED :
        outcome === "failed" ? OtpStatus.DELIVERY_FAILED : OtpStatus.DELIVERY_UNCERTAIN }) };
    return row;
  };
  vi.spyOn(repository, "findRevisedByBinding").mockImplementation(async (binding, tx) => {
    expect(tx).toBe(context);
    return row?.bindingDigest === binding.bindingDigest ? row : null;
  });
  const reserveInitial = vi.spyOn(repository, "reserveInitial").mockImplementation(async (binding, id, candidate, now, tx) => {
    expect(tx).toBe(context);
    const delivery = pending(candidate, now);
    row = { ...binding, id, generation: 0, nextGeneration: 2, revision: 1, status: OtpStatus.PENDING_DELIVERY, otpHash: null,
      failedAttempts: 0, pendingDelivery: delivery, issueHistory: [{ generation: 1, requestIdDigest: candidate.requestIdDigest, outcome: "pending", occurredAt: now }],
      deliveryInformation: null, deliveryExpiresAt: delivery.deliveryExpiresAt, expiresAt: now, verifiedAt: null,
      proofExpiresAt: null, consumedAt: null, purgeAt: after(binding.authorizationExpiresAt, OTP_CONFIG.METADATA_RETENTION_MS), createdAt: now, updatedAt: now };
    return row;
  });
  const reserveReplacement = vi.spyOn(repository, "reserveReplacement").mockImplementation(async (condition, candidate, tx) => {
    expect(tx).toBe(context);
    const previous = current(condition);
    if (!previous) return null;
    const delivery = pending(candidate, condition.now);
    row = { ...previous, status: previous.status === OtpStatus.ACTIVE ? OtpStatus.ACTIVE : OtpStatus.PENDING_DELIVERY,
      revision: previous.revision + 1, nextGeneration: candidate.generation + 1, pendingDelivery: delivery, deliveryExpiresAt: delivery.deliveryExpiresAt,
      issueHistory: [...previous.issueHistory, { generation: candidate.generation, requestIdDigest: candidate.requestIdDigest, outcome: "pending", occurredAt: condition.now }] };
    return row;
  });
  const promote = vi.spyOn(repository, "promoteCandidate").mockImplementation(async (condition, providerMessageId, tx) => {
    expect(tx).toBe(context);
    const previous = owned(condition);
    if (!previous?.pendingDelivery) return null;
    row = { ...previous, status: OtpStatus.ACTIVE, generation: previous.pendingDelivery.generation, revision: previous.revision + 1,
      otpHash: previous.pendingDelivery.otpHash, failedAttempts: 0, pendingDelivery: null,
      expiresAt: new Date(Math.min(condition.now.getTime() + OTP_CONFIG.VALIDITY_MS, previous.authorizationExpiresAt.getTime())),
      deliveryInformation: { providerMessageId, acceptedAt: condition.now, failedAt: null },
      issueHistory: previous.issueHistory.map((entry) => entry.outcome === "pending" ? { ...entry, outcome: "accepted" } : entry) };
    return row;
  });
  vi.spyOn(repository, "settleCandidateFailure").mockImplementation(async (condition, outcome, tx) => {
    expect(tx).toBe(context);
    const previous = owned(condition);
    return previous ? settle(previous, outcome, condition.now) : null;
  });
  vi.spyOn(repository, "expireRevised").mockImplementation(async (condition, tx) => {
    expect(tx).toBe(context);
    const previous = current(condition);
    return previous?.pendingDelivery && previous.pendingDelivery.deliveryExpiresAt <= condition.now ? settle(previous, "uncertain", condition.now) : null;
  });
  const send = vi.fn(async (_message: ISmsOtpMessage, _signal?: AbortSignal): Promise<ISmsDeliveryResult> => accepted);
  const email = vi.fn(async () => ({ accepted: true, providerMessageId: "synthetic-email" }));
  const sms = { sendOtp: (message: ISmsOtpMessage, signal?: AbortSignal) => {
    expect(inTransaction).toBe(false);
    return send(message, signal);
  } };
  const limits = new OtpRateLimits(rateRepository, security);
  const issuer = new OtpIssuer(repository, limits, security, transactions, sms, { sendOtp: email }, repository);
  const generate = new GenerateOtpUseCase(issuer);
  const resend = new ResendOtpUseCase(issuer);
  const resolver = vi.fn<ResolveRevisedOtpAuthorization>(async () => authorization);
  const issue = (requestId: string = randomUUID()) => generate.executeRevised({ requestId }, resolver);
  const replace = (result: IRevisedOtpDeliveryDTO, requestId = randomUUID()) => resend.executeRevised({ ...reference(result), requestId }, resolver);
  const hourCount = () => buckets.get(keyOf({ scopeType: OtpRateLimitScope.DESTINATION,
    scopeKey: security.hashRateLimitScope(OtpRateLimitScope.DESTINATION, phone), limitType: OtpRateLimitType.HOURLY_SEND }))?.eventTimestamps.length ?? 0;
  return { security, repository, transactions, issuer, resend, generate, resolver, authorization, issue, replace, send, email,
    row: () => row, hourCount, modes, reserveInitial, reserveReplacement, promote,
    advance: (ms: number) => vi.setSystemTime(after(new Date(), ms)) };
}

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("revised OTP issuance orchestration", () => {
  it("dispatches only after reservation commit and returns sanitized metadata", async () => {
    const f = fixture();
    f.send.mockImplementationOnce(async (message) => {
      expect(f.row()?.status).toBe(OtpStatus.PENDING_DELIVERY);
      expect(f.row()?.pendingDelivery?.otpHash).not.toBe(message.otp);
      expect(f.hourCount()).toBe(1);
      return accepted;
    });
    const result = await f.issue();
    expect(result).toEqual({ channel: OtpChannel.SMS, delivery: "accepted", challengeId: f.row()?.id, generation: 1 });
    expect(f.row()?.pendingDelivery).toBeNull();
    expect(f.send).toHaveBeenCalledTimes(1);
    expect(f.email).not.toHaveBeenCalled();
  });

  it("normalizes equivalent UUIDs and never dispatches or charges twice", async () => {
    const f = fixture();
    const request = randomUUID();
    const original = await f.issue(request);
    await expect(f.issue(` ${request.toUpperCase()} `)).resolves.toEqual(original);
    expect(f.hourCount()).toBe(1);
    expect(f.send).toHaveBeenCalledTimes(1);
  });

  it.each(["", "not-a-uuid", "00000000-0000-0000-0000-000000000000"])("rejects invalid request correlation %s before authorization or dispatch", async (request) => {
    const f = fixture();
    await expect(f.issue(request)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect(f.resolver).not.toHaveBeenCalled();
    expect(f.send).not.toHaveBeenCalled();
  });

  it("separates request and ownership digests and scopes both to the operation", () => {
    const f = fixture();
    const binding = f.security.hashRevisedOperationBinding(f.authorization);
    const requestId = randomUUID();
    const requestDigest = f.security.hashRevisedRequestCorrelation(binding, requestId);
    expect(requestDigest).not.toBe(f.security.hashRevisedRequestCorrelation("b".repeat(64), requestId));
    const owner = f.security.hashRevisedDispatchOwner(binding, "a".repeat(24), 1, requestDigest, "c".repeat(64));
    expect(owner).not.toBe(requestDigest);
    expect(owner).not.toBe(f.security.hashRevisedDispatchOwner(binding, "a".repeat(24), 2, requestDigest, "c".repeat(64)));
    expect(owner).not.toBe(f.security.hashRevisedDispatchOwner(binding, "a".repeat(24), 1, requestDigest, "d".repeat(64)));
  });

  it("fails closed when the resolver or revised repository is missing", async () => {
    const f = fixture();
    // @ts-expect-error Deliberately test missing runtime authorization.
    await expect(f.generate.executeRevised({ requestId: randomUUID() })).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    await expect(f.generate.executeRevised({ requestId: randomUUID() }, async () => null)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect(f.send).not.toHaveBeenCalled();
    const legacy = new OtpIssuer(f.repository, new OtpRateLimits({ async findByScope() { return null; }, async compareAndSet() { return false; } }, f.security),
      f.security, f.transactions, { sendOtp: f.send }, { sendOtp: f.email });
    await expect(legacy.issueRevised({ requestId: randomUUID() }, f.resolver)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect(f.hourCount()).toBe(0);
  });

  it.each(["failed", "uncertain"] as const)("settles initial %s delivery without any public challenge reference", async (outcome) => {
    const f = fixture();
    const requestId = randomUUID();
    f.send.mockResolvedValueOnce({ outcome });
    await expect(f.issue(requestId)).resolves.toEqual({ channel: OtpChannel.SMS, delivery: outcome });
    expect(f.row()).toMatchObject({ generation: 0, pendingDelivery: null, otpHash: null, nextGeneration: 2 });
    await expect(f.issue(requestId)).resolves.toEqual({ channel: OtpChannel.SMS, delivery: outcome });
    expect(f.hourCount()).toBe(1);
    expect(f.send).toHaveBeenCalledTimes(1);
    f.advance(OTP_CONFIG.RESEND_COOLDOWN_MS);
    expect(reference(await f.issue()).generation).toBe(2);
  });

  it("generates a different numeric code and rejects a superseded accepted correlation", async () => {
    const f = fixture();
    vi.spyOn(f.security, "generateOtp").mockReturnValueOnce("123456").mockReturnValueOnce("123456").mockReturnValueOnce("654321");
    const requestId = randomUUID();
    const first = await f.issue(requestId);
    f.advance(OTP_CONFIG.RESEND_COOLDOWN_MS);
    const second = await f.replace(first);
    expect(reference(second)).toEqual({ challengeId: reference(first).challengeId, generation: 2 });
    expect(f.send.mock.calls.map(([message]) => message.otp)).toEqual(["123456", "654321"]);
    await expect(f.issue(requestId)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_CONFLICT });
    expect(f.hourCount()).toBe(2);
  });

  it("rejects replay of an expired accepted generation", async () => {
    const f = fixture();
    const requestId = randomUUID();
    await f.issue(requestId);
    f.advance(OTP_CONFIG.VALIDITY_MS);
    await expect(f.issue(requestId)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_CONFLICT });
    expect(f.send).toHaveBeenCalledTimes(1);
  });

  it("dispatches only the candidate returned by a committed transaction retry", async () => {
    const f = fixture();
    vi.spyOn(f.security, "generateOtp").mockReturnValueOnce("123456").mockReturnValueOnce("654321");
    f.modes.push("retry", "retry");
    const result = await f.issue();
    expect(result.delivery).toBe("accepted");
    expect(f.reserveInitial).toHaveBeenCalledTimes(2);
    expect(f.promote).toHaveBeenCalledTimes(2);
    const first = f.reserveInitial.mock.calls[0][2];
    const committed = f.reserveInitial.mock.calls[1][2];
    expect(first.dispatchOwnerDigest).not.toBe(committed.dispatchOwnerDigest);
    expect(first.otpHash).not.toBe(committed.otpHash);
    expect(f.promote.mock.calls.every(([condition]) => condition.dispatchOwnerDigest === committed.dispatchOwnerDigest)).toBe(true);
    expect(f.send).toHaveBeenCalledTimes(1);
    expect(f.send.mock.calls[0][0].otp).toBe("654321");
    expect(f.hourCount()).toBe(1);
  });

  it("never dispatches if the reservation transaction rolls back", async () => {
    const f = fixture();
    f.modes.push("abort");
    await expect(f.issue()).resolves.toEqual(uncertainty);
    expect(f.row()).toBeNull();
    expect(f.hourCount()).toBe(0);
    expect(f.send).not.toHaveBeenCalled();
  });

  it("rejects mismatched returned dispatch ownership and rolls back the candidate and budget", async () => {
    const f = fixture();
    const reserve = f.reserveInitial.getMockImplementation();
    if (!reserve) throw new Error("Missing synthetic reservation implementation");
    f.reserveInitial.mockImplementationOnce(async (...args) => {
      const challenge = await reserve(...args);
      if (!challenge.pendingDelivery) throw new Error("Missing synthetic candidate");
      return { ...challenge, pendingDelivery: { ...challenge.pendingDelivery, dispatchOwnerDigest: "d".repeat(64) } };
    });
    await expect(f.issue()).rejects.toMatchObject({ errorCode: ErrorCode.OTP_CONFLICT });
    expect(f.row()).toBeNull();
    expect(f.hourCount()).toBe(0);
    expect(f.send).not.toHaveBeenCalled();
  });

  it("rejects malformed and stale resend references without reserving another candidate", async () => {
    const f = fixture();
    const first = await f.issue();
    const ref = reference(first);
    f.advance(OTP_CONFIG.RESEND_COOLDOWN_MS);
    await expect(f.resend.executeRevised({ ...ref, generation: 0, requestId: randomUUID() }, f.resolver))
      .rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    await expect(f.resend.executeRevised({ ...ref, generation: 2, requestId: randomUUID() }, f.resolver))
      .rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect(f.hourCount()).toBe(1);
    expect(f.send).toHaveBeenCalledTimes(1);
  });

  it("classifies an ambiguous provider exception as uncertain without redispatch", async () => {
    const f = fixture();
    const requestId = randomUUID();
    f.send.mockRejectedValueOnce(new Error("synthetic private provider detail"));
    await expect(f.issue(requestId)).resolves.toEqual(uncertainty);
    expect(f.row()).toMatchObject({ status: OtpStatus.DELIVERY_UNCERTAIN, pendingDelivery: null, otpHash: null });
    await expect(f.issue(requestId)).resolves.toEqual(uncertainty);
    expect(f.send).toHaveBeenCalledTimes(1);
    expect(f.hourCount()).toBe(1);
  });

  it("withholds dispatch following an ambiguous reservation commit and never recovers ownership from a read", async () => {
    const f = fixture();
    const requestId = randomUUID();
    f.modes.push("ambiguous");
    await expect(f.issue(requestId)).resolves.toEqual(uncertainty);
    expect(f.row()?.pendingDelivery).not.toBeNull();
    await expect(f.issue(requestId)).resolves.toEqual(uncertainty);
    expect(f.send).not.toHaveBeenCalled();
    expect(f.hourCount()).toBe(1);
    f.advance(OTP_CONFIG.PENDING_DELIVERY_TIMEOUT_MS);
    await expect(f.issue(randomUUID())).rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
    expect(f.row()).toMatchObject({ status: OtpStatus.DELIVERY_UNCERTAIN, pendingDelivery: null });
    expect(f.row()?.issueHistory[0].outcome).toBe("uncertain");
    expect(f.send).not.toHaveBeenCalled();
  });

  it("returns no reference after failed finalization and reconciles the abandoned candidate", async () => {
    const f = fixture();
    const requestId = randomUUID();
    f.promote.mockResolvedValueOnce(null);
    await expect(f.issue(requestId)).resolves.toEqual(uncertainty);
    expect(f.row()?.pendingDelivery).not.toBeNull();
    f.advance(OTP_CONFIG.PENDING_DELIVERY_TIMEOUT_MS);
    await expect(f.issue(requestId)).resolves.toEqual(uncertainty);
    expect(f.row()).toMatchObject({ status: OtpStatus.DELIVERY_UNCERTAIN, pendingDelivery: null });
    expect(f.send).toHaveBeenCalledTimes(1);
  });

  it("returns no reference on ambiguous finalization, but a duplicate can confirm committed active state", async () => {
    const f = fixture();
    const requestId = randomUUID();
    f.modes.push("commit", "ambiguous");
    await expect(f.issue(requestId)).resolves.toEqual(uncertainty);
    expect(f.row()?.status).toBe(OtpStatus.ACTIVE);
    expect(reference(await f.issue(requestId)).generation).toBe(1);
    expect(f.send).toHaveBeenCalledTimes(1);
    expect(f.hourCount()).toBe(1);
  });

  it.each(["accept", "reject"] as const)("times out safely when the provider later %ss", async (late) => {
    const f = fixture();
    const provider = deferred<ISmsDeliveryResult>();
    const started = deferred<void>();
    f.send.mockImplementationOnce(async () => { started.resolve(); return provider.promise; });
    const request = f.issue();
    await started.promise;
    await vi.advanceTimersByTimeAsync(OTP_CONFIG.PENDING_DELIVERY_TIMEOUT_MS);
    await expect(request).resolves.toEqual(uncertainty);
    expect(f.send.mock.calls[0][1]?.aborted).toBe(true);
    if (late === "accept") provider.resolve(accepted); else provider.reject(new Error("synthetic late rejection"));
    await Promise.resolve();
    expect(f.row()).toMatchObject({ status: OtpStatus.DELIVERY_UNCERTAIN, pendingDelivery: null, otpHash: null });
    expect(f.promote).not.toHaveBeenCalled();
    expect(f.send).toHaveBeenCalledTimes(1);
    expect(f.hourCount()).toBe(1);
  });

  it("does not start dispatch when the original authorization leaves insufficient time", async () => {
    const f = fixture();
    f.authorization.authorizationExpiresAt = after(baseTime, 500);
    await expect(f.issue()).resolves.toEqual(uncertainty);
    expect(f.send).not.toHaveBeenCalled();
    expect(f.hourCount()).toBe(1);
    expect(f.row()?.pendingDelivery).toBeNull();
  });
});
