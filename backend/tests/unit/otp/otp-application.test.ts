import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";

import { OTP_CONFIG, REVISED_OTP_VERSIONS } from "../../../src/config/otp.config.js";
import type { RevisedOtpAuthorization } from "../../../src/modules/otp/application/services/otp-authorization.js";
import { OtpIssuer } from "../../../src/modules/otp/application/services/otp-issuer.js";
import { OtpProofConsumptionService } from "../../../src/modules/otp/application/services/otp-proof-consumption.service.js";
import { OtpRateLimits } from "../../../src/modules/otp/application/services/otp-rate-limits.js";
import { GenerateOtpUseCase } from "../../../src/modules/otp/application/use-cases/generate-otp.use-case.js";
import { ResendOtpUseCase } from "../../../src/modules/otp/application/use-cases/resend-otp.use-case.js";
import { VerifyOtpUseCase } from "../../../src/modules/otp/application/use-cases/verify-otp.use-case.js";
import type { IOtpChallenge, IRevisedOtpChallenge } from "../../../src/modules/otp/domain/entities/otp-challenge.entity.js";
import type { IOtpChallengeRepository } from "../../../src/modules/otp/domain/repositories/otp-challenge.repository.interface.js";
import type { IOtpRateLimitRepository } from "../../../src/modules/otp/domain/repositories/otp-rate-limit.repository.interface.js";
import type { IEmailOtpService } from "../../../src/modules/otp/domain/services/email-otp.service.interface.js";
import type { ISmsDeliveryResult, ISmsOtpMessage, ISmsService, RevisedSmsDeliveryResult } from "../../../src/modules/otp/domain/services/sms.service.interface.js";
import type { RevisedOtpHashContext } from "../../../src/modules/otp/domain/services/otp-security.service.interface.js";
import { NodeOtpSecurityService } from "../../../src/modules/otp/infrastructure/services/node-otp-security.service.js";
import {
  ErrorCode, OtpChannel, OtpPurpose, OtpRateLimitScope, OtpRateLimitType, OtpStatus, OtpSubjectType,
} from "../../../src/shared/constants/enums/index.js";
import type { RevisedOtpPurpose } from "../../../src/shared/constants/enums/index.js";
import type { ITransactionManager } from "../../../src/shared/interfaces/transaction-manager.interface.js";

type Bucket = NonNullable<Awaited<ReturnType<IOtpRateLimitRepository["findByScope"]>>>;

function fixture() {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
  let rows = new Map<string, IOtpChallenge>();
  let buckets = new Map<string, Bucket>();
  let inTransaction = false;
  let retryNext = false;
  const context = { transactionId: "test" };
  const security = new NodeOtpSecurityService("ab".repeat(32));
  const bucketKey = (key: Parameters<IOtpRateLimitRepository["findByScope"]>[0]) =>
    JSON.stringify([key.scopeType, key.scopeKey, key.limitType]);

  const transactions: ITransactionManager = {
    async execute(operation) {
      expect(inTransaction).toBe(false);
      const beforeRows = structuredClone(rows);
      const beforeBuckets = structuredClone(buckets);
      const retry = retryNext;
      retryNext = false;
      inTransaction = true;
      try {
        if (retry) {
          await operation(context);
          rows = structuredClone(beforeRows);
          buckets = structuredClone(beforeBuckets);
        }
        return await operation(context);
      } catch (error) {
        rows = beforeRows;
        buckets = beforeBuckets;
        throw error;
      } finally {
        inTransaction = false;
      }
    },
  };
  function update(id: string, predicate: (row: IOtpChallenge) => boolean, changes: Partial<IOtpChallenge>) {
    const row = rows.get(id);
    if (!row || !predicate(row)) return null;
    const next = { ...row, ...changes };
    rows.set(id, next);
    return next;
  }
  const rateRepository: IOtpRateLimitRepository = {
    async findByScope(key, transaction) {
      expect(transaction).toBe(context);
      return buckets.get(bucketKey(key)) ?? null;
    },
    async compareAndSet(key, expected, next, transaction) {
      expect(transaction).toBe(context);
      expect(buckets.get(bucketKey(key)) ?? null).toBe(expected);
      buckets.set(bucketKey(key), { ...key, ...next, id: key.scopeKey, createdAt: new Date(), updatedAt: new Date() });
      return true;
    },
  };
  const pending = (row: IOtpChallenge) => row.status === OtpStatus.PENDING_DELIVERY;
  const live = [OtpStatus.PENDING_DELIVERY, OtpStatus.ACTIVE, OtpStatus.VERIFIED];
  const challenges: IOtpChallengeRepository = {
    async create(data, transaction) {
      expect(transaction).toBe(context);
      const row = {
        ...data, status: OtpStatus.PENDING_DELIVERY, failedAttempts: 0, deliveryInformation: null,
        verifiedAt: null, proofExpiresAt: null, consumedAt: null, createdAt: new Date(), updatedAt: new Date(),
      };
      rows.set(data.id, row);
      return row;
    },
    async findById(id) { return rows.get(id) ?? null; },
    async findLiveBySubjectPurposeAndChannel(subject) {
      return [...rows.values()].find((row) => row.subjectId === subject.subjectId &&
        row.subjectType === subject.subjectType && row.purpose === subject.purpose &&
        row.channel === subject.channel && live.includes(row.status)) ?? null;
    },
    async recordDeliveryAccepted(id, delivery) {
      expect(inTransaction).toBe(false);
      return update(id, (row) => pending(row) && row.deliveryExpiresAt > delivery.now, {
        status: OtpStatus.ACTIVE, expiresAt: delivery.expiresAt,
      });
    },
    async recordDeliveryFailed(id, _failedAt, purgeAt) {
      expect(inTransaction).toBe(false);
      return update(id, pending, { status: OtpStatus.DELIVERY_FAILED, otpHash: null, purgeAt });
    },
    async recordFailedAttempt(condition, limit, transaction) {
      expect(transaction).toBe(context);
      const attempts = condition.expectedFailedAttempts + 1;
      return update(condition.id, (row) => row.status === OtpStatus.ACTIVE && row.failedAttempts === condition.expectedFailedAttempts, {
        failedAttempts: attempts,
        ...(attempts >= limit.maximumAttempts ? { status: OtpStatus.LOCKED, otpHash: null } : {}),
      });
    },
    async markVerified(condition, proof, transaction) {
      expect(transaction).toBe(context);
      return update(condition.id, (row) => row.status === OtpStatus.ACTIVE, {
        status: OtpStatus.VERIFIED, verifiedAt: condition.now, proofExpiresAt: proof.expiresAt, otpHash: null,
      });
    },
    async consumeProof(condition, purgeAt, transaction) {
      expect(transaction).toBe(context);
      return update(condition.id, (row) => row.status === OtpStatus.VERIFIED && row.consumedAt === null &&
        row.proofExpiresAt !== null && row.proofExpiresAt > condition.now &&
        row.bindingDigest === condition.bindingDigest && row.channel === condition.channel &&
        row.purpose === condition.purpose && row.subjectType === condition.subjectType &&
        row.subjectId === condition.subjectId && row.destination === condition.destination, {
        status: OtpStatus.CONSUMED, consumedAt: condition.now, purgeAt,
      });
    },
    async invalidate(condition, purgeAt, transaction) {
      expect(transaction).toBe(context);
      return update(condition.id, (row) => row.status === condition.expectedStatus && row.channel === condition.channel, {
        status: OtpStatus.INVALIDATED, otpHash: null, purgeAt,
      });
    },
    async expire() { throw new Error("Unexpected expiration write"); },
  };
  const sendEmail = vi.fn(async (_message: ISmsOtpMessage): ReturnType<IEmailOtpService["sendOtp"]> => {
    expect(inTransaction).toBe(false);
    return { accepted: true, providerMessageId: "email" };
  });
  const sendSms = vi.fn(async (_message: ISmsOtpMessage): Promise<ISmsDeliveryResult> => {
    expect(inTransaction).toBe(false);
    return { outcome: "accepted", providerMessageId: "sms" };
  });
  const limits = new OtpRateLimits(rateRepository, security);
  const issuer = new OtpIssuer(challenges, limits, security, transactions, { sendOtp: sendSms }, { sendOtp: sendEmail });
  const draft = {
    subjectId: "a".repeat(24), subjectType: OtpSubjectType.REGISTRATION_DRAFT,
    purpose: OtpPurpose.STUDENT_ACCOUNT_ACTIVATION, clientIp: "127.0.0.1", operation: ["draft", "1"] as const,
  };
  const email = async () => ({ ...draft, channel: OtpChannel.EMAIL, destination: " Student@Example.com " });
  const sms = async () => ({ ...draft, channel: OtpChannel.SMS, destination: "+91 98765-43210" });
  return {
    sendEmail, sendSms, email, sms, transactions, row: (id: string) => rows.get(id),
    retryOnce: () => { retryNext = true; },
    seedEmailWindow: async (type: OtpRateLimitType, count: number) => {
      const key = {
        scopeType: OtpRateLimitScope.DESTINATION, limitType: type,
        scopeKey: security.hashRateLimitScope(OtpRateLimitScope.DESTINATION, "student@example.com"),
      };
      await transactions.execute((transaction) => rateRepository.compareAndSet(key, null, {
        eventTimestamps: Array.from({ length: count }, () => new Date()), cycleSendCount: 0,
        nextAllowedAt: null, blockedUntil: null, purgeAt: new Date(Date.now() + OTP_CONFIG.METADATA_RETENTION_MS),
      }, transaction));
    },
    generate: new GenerateOtpUseCase(issuer), resend: new ResendOtpUseCase(issuer),
    verify: new VerifyOtpUseCase(challenges, limits, security, transactions),
    consume: new OtpProofConsumptionService(challenges, security),
  };
}

afterEach(() => vi.useRealTimers());

describe("revised OTP domain and policy contracts", () => {
  it("centralizes the approved limits while retaining existing shared bucket capacity", () => {
    expect(OTP_CONFIG).toMatchObject({
      LENGTH: 6,
      VALIDITY_MS: 300_000,
      PROOF_VALIDITY_MS: 600_000,
      RESEND_COOLDOWN_MS: 60_000,
      MAX_SENDS_PER_CYCLE: 5,
      MAX_INCORRECT_ATTEMPTS_PER_CHALLENGE: 5,
      MAX_AGGREGATE_INCORRECT_ATTEMPTS: 10,
      AGGREGATE_INCORRECT_ATTEMPTS_WINDOW_MS: 1_800_000,
      MAX_HOURLY_SENDS_PER_PHONE: 5,
      MAX_HOURLY_SENDS_PER_DESTINATION: 10,
      HOURLY_SEND_WINDOW_MS: 3_600_000,
      MAX_DAILY_SENDS_PER_DESTINATION: 20,
      DAILY_SEND_WINDOW_MS: 86_400_000,
      RECOVERY_PERIOD_MS: 1_800_000,
      AUTOMATIC_RESEND: false,
      MAX_ISSUE_HISTORY_ENTRIES: 20,
    });
  });

  it("distinguishes the legacy and revised lifecycle and binding contracts", () => {
    expect(REVISED_OTP_VERSIONS).toEqual({ POLICY: 2, BINDING: 3 });
    expect(OtpStatus.DELIVERY_UNCERTAIN).toBe("DELIVERY_UNCERTAIN");
    expectTypeOf<IRevisedOtpChallenge["policyVersion"]>().toEqualTypeOf<2>();
    expectTypeOf<IRevisedOtpChallenge["bindingVersion"]>().toEqualTypeOf<3>();
    expectTypeOf<IRevisedOtpChallenge>().not.toMatchTypeOf<IOtpChallenge>();
    expectTypeOf<IOtpChallenge>().not.toMatchTypeOf<IRevisedOtpChallenge>();
    expectTypeOf<IRevisedOtpChallenge["purpose"]>().toEqualTypeOf<RevisedOtpPurpose>();
    expectTypeOf<RevisedOtpHashContext["bindingVersion"]>().toEqualTypeOf<3>();
    expectTypeOf<RevisedOtpHashContext["generation"]>().toEqualTypeOf<number>();
  });

  it("requires purpose-specific subjects and account bindings", () => {
    type Registration = Extract<RevisedOtpAuthorization, { purpose: OtpPurpose.STUDENT_REGISTRATION }>;
    type Recovery = Extract<RevisedOtpAuthorization, { purpose: OtpPurpose.FORGOT_PASSWORD }>;
    type PhoneChange = Extract<RevisedOtpAuthorization, { purpose: OtpPurpose.CHANGE_PHONE_NUMBER }>;
    expectTypeOf<Registration["subjectType"]>().toEqualTypeOf<OtpSubjectType.REGISTRATION_DRAFT>();
    expectTypeOf<Registration["accountId"]>().toEqualTypeOf<null>();
    expectTypeOf<Recovery["subjectType"]>().toEqualTypeOf<OtpSubjectType.PASSWORD_RECOVERY_SESSION>();
    expectTypeOf<Recovery["securityVersion"]>().toEqualTypeOf<number>();
    expectTypeOf<PhoneChange["subjectType"]>().toEqualTypeOf<OtpSubjectType.PROFILE_CHANGE_REQUEST>();
    expectTypeOf<PhoneChange["accountId"]>().toEqualTypeOf<string>();
    expectTypeOf<RevisedOtpAuthorization["channel"]>().toEqualTypeOf<OtpChannel.SMS>();
  });

  it("requires independent accepted, failed and uncertain delivery outcomes", () => {
    expectTypeOf<Extract<RevisedSmsDeliveryResult, { outcome: "accepted" }>["providerMessageId"]>()
      .toEqualTypeOf<string | null>();
    expectTypeOf<RevisedSmsDeliveryResult["outcome"]>().toEqualTypeOf<"accepted" | "failed" | "uncertain">();
    expectTypeOf<RevisedSmsDeliveryResult>().toEqualTypeOf<ISmsDeliveryResult>();
    expectTypeOf<Awaited<ReturnType<ISmsService["sendOtp"]>>>().toEqualTypeOf<ISmsDeliveryResult>();
  });

  it.each([
    [OtpPurpose.STUDENT_REGISTRATION, OtpSubjectType.REGISTRATION_DRAFT],
    [OtpPurpose.FORGOT_PASSWORD, OtpSubjectType.PASSWORD_RECOVERY_SESSION],
    [OtpPurpose.CHANGE_PHONE_NUMBER, OtpSubjectType.PROFILE_CHANGE_REQUEST],
  ] as const)("rejects %s in the existing legacy authorization path", async (purpose, subjectType) => {
    const f = fixture();
    const revised = async () => ({ ...await f.sms(), purpose, subjectType });
    await expect(f.generate.execute(revised)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect(f.sendSms).not.toHaveBeenCalled();
    expect(f.sendEmail).not.toHaveBeenCalled();
  });

  it("retains the existing Staff-assisted activation purpose", async () => {
    const f = fixture();
    const staff = async () => ({ ...await f.sms(), purpose: OtpPurpose.STAFF_ASSISTED_ACTIVATION });
    expect((await f.generate.execute(staff)).delivery).toBe("accepted");
    expect(f.sendSms).toHaveBeenCalledTimes(1);
  });
});

describe("OTP application", () => {
  it("preserves the legacy SMS failure response when provider acceptance is uncertain", async () => {
    const f = fixture();
    f.sendSms.mockResolvedValueOnce({ outcome: "uncertain" });
    const issued = await f.generate.execute(f.sms);
    expect(issued).toEqual({ challengeId: expect.any(String), channel: OtpChannel.SMS, delivery: "failed" });
    expect(f.row(issued.challengeId)).toMatchObject({ status: OtpStatus.DELIVERY_FAILED, otpHash: null });
    expect(f.sendSms).toHaveBeenCalledTimes(1);
  });

  it("reuses the successful channel when a paired send is retried", async () => {
    const f = fixture();
    f.sendSms.mockResolvedValueOnce({ outcome: "failed" });
    const first = await f.generate.executeRegistrationPair(f.email, f.sms);
    expect(first.email.delivery).toBe("accepted");
    expect(first.sms.delivery).toBe("failed");
    expect(f.sendEmail.mock.calls[0][0].otp).not.toBe(f.sendSms.mock.calls[0][0].otp);
    vi.advanceTimersByTime(OTP_CONFIG.RESEND_COOLDOWN_MS);
    const retry = await f.generate.executeRegistrationPair(f.email, f.sms);
    expect(retry.email).toEqual(first.email);
    expect(retry.sms.delivery).toBe("accepted");
    expect(f.sendEmail).toHaveBeenCalledTimes(1);
    expect(f.sendSms).toHaveBeenCalledTimes(2);
  });

  it("isolates channels, tolerates partial delivery and dispatches once after a retry", async () => {
    const f = fixture();
    f.retryOnce();
    const email = await f.generate.execute(f.email);
    f.sendSms.mockRejectedValueOnce(new Error("private provider detail"));
    const sms = await f.generate.execute(f.sms);
    expect(email.delivery).toBe("accepted");
    expect(sms.delivery).toBe("failed");
    expect(f.sendEmail).toHaveBeenCalledTimes(1);
    expect(f.sendEmail.mock.calls[0][0].destination).toBe("student@example.com");
    expect(f.sendSms.mock.calls[0][0].destination).toBe("+919876543210");
    expect(f.row(email.challengeId)?.status).toBe(OtpStatus.ACTIVE);
    expect(f.row(sms.challengeId)?.otpHash).toBeNull();
    await expect(f.resend.execute(sms.challengeId, f.sms)).rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
  });

  it("preserves the other channel's proof and the latest challenge on a denied resend", async () => {
    const f = fixture();
    const email = await f.generate.execute(f.email);
    const secondChannel = await f.generate.execute(f.sms);
    const otp = f.sendSms.mock.calls[0][0].otp;
    await f.verify.execute({ challengeId: secondChannel.challengeId, otp }, f.sms);
    let latest = email;
    for (let attempt = 0; attempt < OTP_CONFIG.MAX_RESENDS; attempt++) {
      vi.advanceTimersByTime(OTP_CONFIG.RESEND_COOLDOWN_MS);
      latest = await f.resend.execute(latest.challengeId, f.email);
    }
    vi.advanceTimersByTime(OTP_CONFIG.RESEND_COOLDOWN_MS);
    await expect(f.resend.execute(latest.challengeId, f.email)).rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
    expect(f.row(latest.challengeId)?.status).toBe(OtpStatus.ACTIVE);
    expect(f.row(secondChannel.challengeId)?.status).toBe(OtpStatus.VERIFIED);
    vi.advanceTimersByTime(OTP_CONFIG.RECOVERY_PERIOD_MS - OTP_CONFIG.RESEND_COOLDOWN_MS);
    expect((await f.resend.execute(latest.challengeId, f.email)).delivery).toBe("accepted");
  });

  it.each([
    [OtpRateLimitType.HOURLY_SEND, OTP_CONFIG.MAX_HOURLY_SENDS_PER_DESTINATION],
    [OtpRateLimitType.DAILY_SEND, OTP_CONFIG.MAX_DAILY_SENDS_PER_DESTINATION],
  ])("blocks a saturated %s window before dispatch", async (type, count) => {
    const f = fixture();
    await f.seedEmailWindow(type, count);
    await expect(f.generate.execute(f.email)).rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
    expect(f.sendEmail).not.toHaveBeenCalled();
  });

  it("commits wrong attempts and enforces challenge and aggregate limits across replacements", async () => {
    const f = fixture();
    let hit = await f.generate.execute(f.email);
    for (let cycle = 0; cycle < 2; cycle++) {
      const wrong = f.sendEmail.mock.calls[cycle][0].otp === "000000" ? "000001" : "000000";
      for (let count = 0; count < OTP_CONFIG.MAX_INCORRECT_ATTEMPTS_PER_CHALLENGE; count++) {
        await expect(f.verify.execute({ challengeId: hit.challengeId, otp: wrong }, f.email))
          .rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
      }
      expect(f.row(hit.challengeId)?.failedAttempts).toBe(OTP_CONFIG.MAX_INCORRECT_ATTEMPTS_PER_CHALLENGE);
      expect(f.row(hit.challengeId)?.status).toBe(OtpStatus.LOCKED);
      await expect(f.verify.execute({ challengeId: hit.challengeId, otp: wrong }, f.email))
        .rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
      vi.advanceTimersByTime(OTP_CONFIG.RESEND_COOLDOWN_MS);
      hit = await f.resend.execute(hit.challengeId, f.email);
    }
    await expect(f.verify.execute({ challengeId: hit.challengeId, otp: f.sendEmail.mock.calls[2][0].otp }, f.email))
      .rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
  });

  it("rejects invalid bindings and expired codes without changing verification state", async () => {
    const f = fixture();
    const { challengeId } = await f.generate.execute(f.email);
    const otp = f.sendEmail.mock.calls[0][0].otp;
    const changed = async () => ({ ...await f.email(), operation: ["draft", "2"] as const });
    const invalid = async () => ({ ...await f.email(), destination: "invalid" });
    await expect(f.verify.execute({ challengeId, otp }, changed)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    await expect(f.verify.execute({ challengeId, otp }, invalid)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    await expect(f.verify.execute({ challengeId, otp }, f.sms)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    vi.advanceTimersByTime(OTP_CONFIG.VALIDITY_MS);
    await expect(f.verify.execute({ challengeId, otp }, f.email)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_EXPIRED });
    expect(f.row(challengeId)?.failedAttempts).toBe(0);
  });

  it("provides single-use proofs and rolls both consumptions back on a paired failure", async () => {
    const f = fixture();
    const email = await f.generate.execute(f.email);
    const sms = await f.generate.execute(f.sms);
    const otp = f.sendEmail.mock.calls[0][0].otp;
    await f.verify.execute({ challengeId: email.challengeId, otp }, f.email);
    const expiry = f.row(email.challengeId)?.proofExpiresAt;
    await expect(f.verify.execute({ challengeId: email.challengeId, otp }, f.email)).rejects.toThrow();
    expect(f.row(email.challengeId)?.proofExpiresAt).toEqual(expiry);
    expect(f.row(email.challengeId)?.otpHash).toBeNull();
    await expect(f.transactions.execute(async (context) => {
      await f.consume.consume(email.challengeId, f.email, context);
      await f.consume.consume(sms.challengeId, f.sms, context);
    })).rejects.toThrow();
    expect(f.row(email.challengeId)?.status).toBe(OtpStatus.VERIFIED);

    await f.verify.execute({ challengeId: sms.challengeId, otp: f.sendSms.mock.calls[0][0].otp }, f.sms);
    await f.transactions.execute(async (context) => {
      await f.consume.consume(email.challengeId, f.email, context);
      await f.consume.consume(sms.challengeId, f.sms, context);
    });
    expect(f.row(sms.challengeId)?.status).toBe(OtpStatus.CONSUMED);
    await expect(f.transactions.execute((context) => f.consume.consume(email.challengeId, f.email, context))).rejects.toThrow();
  });

  it("does not reactivate a challenge after a late provider response", async () => {
    const f = fixture();
    f.sendEmail.mockImplementationOnce(() => new Promise((resolve) => {
      setTimeout(() => resolve({ accepted: true, providerMessageId: "late" }), OTP_CONFIG.PENDING_DELIVERY_TIMEOUT_MS + 1);
    }));
    const generation = f.generate.execute(f.email);
    await vi.advanceTimersByTimeAsync(OTP_CONFIG.PENDING_DELIVERY_TIMEOUT_MS);
    const result = await generation;
    expect(result.delivery).toBe("failed");
    await vi.advanceTimersByTimeAsync(1);
    expect(f.row(result.challengeId)?.status).toBe(OtpStatus.DELIVERY_FAILED);
  });
});
