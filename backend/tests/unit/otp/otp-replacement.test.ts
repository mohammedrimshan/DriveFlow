import { describe, expect, it } from "vitest";
import { OTP_CONFIG, REVISED_OTP_VERSIONS } from "../../../src/config/otp.config.js";
import { OtpRateLimits } from "../../../src/modules/otp/application/services/otp-rate-limits.js";
import type { RevisedBoundOtpOperation } from "../../../src/modules/otp/application/services/otp-authorization.js";
import type { IOtpChallenge, IRevisedOtpChallenge } from "../../../src/modules/otp/domain/entities/otp-challenge.entity.js";
import type { IOtpRateLimitRepository } from "../../../src/modules/otp/domain/repositories/otp-rate-limit.repository.interface.js";
import { OtpChallengeMapper } from "../../../src/modules/otp/infrastructure/mappers/otp-challenge.mapper.js";
import { OtpChallengeModel } from "../../../src/modules/otp/infrastructure/models/otp-challenge.model.js";
import { NodeOtpSecurityService } from "../../../src/modules/otp/infrastructure/services/node-otp-security.service.js";
import { ErrorCode, ErrorMessage, OtpChannel, OtpPurpose, OtpRateLimitScope, OtpRateLimitType, OtpStatus, OtpSubjectType } from "../../../src/shared/constants/enums/index.js";

const start = new Date("2026-01-01T00:00:00Z");
const phone = "+919876543210";
const id = "a".repeat(24);
const secretDigest = "b".repeat(64);
const requestDigest = "c".repeat(64);
const authorizationExpiresAt = new Date(start.getTime() + OTP_CONFIG.DAILY_SEND_WINDOW_MS * 2);

function operation(subjectId: string, purpose: OtpPurpose.STUDENT_REGISTRATION | OtpPurpose.FORGOT_PASSWORD | OtpPurpose.CHANGE_PHONE_NUMBER): RevisedBoundOtpOperation {
  const common = {
    policyVersion: REVISED_OTP_VERSIONS.POLICY, bindingVersion: REVISED_OTP_VERSIONS.BINDING,
    channel: OtpChannel.SMS as const, subjectId, destination: phone,
    sessionId: id, operationBindingRevision: 0, authorizationExpiresAt,
    bindingDigest: secretDigest, clientIp: "127.0.0.1",
  };
  if (purpose === OtpPurpose.STUDENT_REGISTRATION) {
    return { ...common, purpose, subjectType: OtpSubjectType.REGISTRATION_DRAFT, accountId: null, securityVersion: null };
  }
  if (purpose === OtpPurpose.FORGOT_PASSWORD) {
    return { ...common, purpose, subjectType: OtpSubjectType.PASSWORD_RECOVERY_SESSION, accountId: id, securityVersion: 1 };
  }
  return { ...common, purpose, subjectType: OtpSubjectType.PROFILE_CHANGE_REQUEST, accountId: id, securityVersion: 1 };
}

function reserved(bound = operation(id, OtpPurpose.STUDENT_REGISTRATION), now = start): IRevisedOtpChallenge {
  const deliveryExpiresAt = new Date(now.getTime() + OTP_CONFIG.PENDING_DELIVERY_TIMEOUT_MS);
  return {
    ...bound, id, generation: 0, nextGeneration: 2, revision: 1,
    status: OtpStatus.PENDING_DELIVERY, otpHash: null, failedAttempts: 0, deliveryInformation: null,
    pendingDelivery: { generation: 1, requestIdDigest: requestDigest, dispatchOwnerDigest: secretDigest,
      otpHash: secretDigest, reservedAt: now, deliveryExpiresAt },
    issueHistory: [{ generation: 1, requestIdDigest: requestDigest, outcome: "pending", occurredAt: now }],
    deliveryExpiresAt, expiresAt: now, verifiedAt: null, proofExpiresAt: null, consumedAt: null,
    purgeAt: new Date(bound.authorizationExpiresAt.getTime() + OTP_CONFIG.METADATA_RETENTION_MS), createdAt: now, updatedAt: now,
  };
}

function legacy(): IOtpChallenge {
  return {
    id, purpose: OtpPurpose.STUDENT_ACCOUNT_ACTIVATION, subjectType: OtpSubjectType.REGISTRATION_DRAFT,
    subjectId: id, channel: OtpChannel.SMS, destination: phone, bindingDigest: secretDigest,
    otpHash: secretDigest, status: OtpStatus.ACTIVE, failedAttempts: 0, deliveryInformation: null,
    deliveryExpiresAt: start, expiresAt: new Date(start.getTime() + OTP_CONFIG.VALIDITY_MS),
    verifiedAt: null, proofExpiresAt: null, consumedAt: null,
    purgeAt: new Date(start.getTime() + OTP_CONFIG.METADATA_RETENTION_MS), createdAt: start, updatedAt: start,
  };
}

describe("versioned OTP persistence contracts", () => {
  it.each(["123456", "", "a".repeat(63), "a".repeat(65), "g".repeat(64), "A".repeat(64), `${secretDigest}\n`])(
    "rejects an invalid legacy OTP digest with a sanitized error (%#)", (otpHash) => {
      expect(() => OtpChallengeMapper.toPersistence({ ...legacy(), otpHash }))
        .toThrow(new Error(ErrorMessage.INVALID_REQUEST));
    });

  it.each(["", "123456", "a".repeat(63), "a".repeat(65), "g".repeat(64), `${secretDigest}\n`])(
    "rejects an invalid legacy binding digest with a sanitized error (%#)", (bindingDigest) => {
      expect(() => OtpChallengeMapper.toPersistence({ ...legacy(), bindingDigest }))
        .toThrow(new Error(ErrorMessage.INVALID_REQUEST));
    });

  it("accepts historical HMAC digests and nullable cleared OTP hashes", () => {
    const original = legacy();
    const security = new NodeOtpSecurityService(secretDigest);
    const bindingDigest = security.hashOperationBinding(original, [id]);
    const otpHash = security.hashOtp("123456", { ...original, challengeId: original.id });
    expect(OtpChallengeMapper.toPersistence({ ...original, bindingDigest, otpHash }))
      .toMatchObject({ bindingDigest, otpHash });
    expect(OtpChallengeMapper.toPersistence({ ...original, bindingDigest, otpHash: null, status: OtpStatus.EXPIRED }))
      .toMatchObject({ bindingDigest, otpHash: null });
  });

  it("keeps historical document reads compatible without permitting malformed new writes", () => {
    const original = legacy();
    const document = new OtpChallengeModel({ ...OtpChallengeMapper.toPersistence(original), bindingDigest: "historical-binding", otpHash: "historical-hash" });
    const mapped = OtpChallengeMapper.toEntity(document);
    expect(mapped).toMatchObject({ bindingDigest: "historical-binding", otpHash: "historical-hash" });
    expect(() => OtpChallengeMapper.toPersistence(mapped)).toThrow(new Error(ErrorMessage.INVALID_REQUEST));
  });

  it("round-trips legacy records without revised defaults", async () => {
    const original = legacy();
    const document = new OtpChallengeModel(OtpChallengeMapper.toPersistence(original));
    await expect(document.validate()).resolves.toBeUndefined();
    expect(document.policyVersion).toBeUndefined();
    expect(document.pendingDelivery).toBeUndefined();
    expect(document.issueHistory).toBeUndefined();
    expect(OtpChallengeMapper.toEntity(document)).toEqual(original);
    expect(() => OtpChallengeMapper.toRevisedEntity(document)).toThrow();
  });

  it("round-trips a revised reservation and rejects the legacy mapper", async () => {
    const entity = reserved();
    const persisted = OtpChallengeMapper.toRevisedPersistence(entity);
    const document = new OtpChallengeModel(persisted);
    await expect(document.validate()).resolves.toBeUndefined();
    const mapped = OtpChallengeMapper.toRevisedEntity(document);
    expect(mapped.pendingDelivery).toEqual(entity.pendingDelivery);
    expect(mapped.issueHistory).toEqual(entity.issueHistory);
    expect(mapped.bindingVersion).toBe(REVISED_OTP_VERSIONS.BINDING);
    expect(mapped.generation).toBe(0);
    expect(mapped.otpHash).toBeNull();
    expect(() => OtpChallengeMapper.toEntity(document)).toThrow();
  });

  it("rejects missing revised fields and incompatible purpose/subject pairs", async () => {
    const persisted = OtpChallengeMapper.toRevisedPersistence(reserved());
    const missingRevision = new OtpChallengeModel({ ...persisted, revision: undefined });
    await expect(missingRevision.validate()).rejects.toThrow();
    expect(() => OtpChallengeMapper.toRevisedEntity(missingRevision)).toThrow();
    expect(() => OtpChallengeMapper.toRevisedEntity(new OtpChallengeModel({ ...persisted, bindingVersion: undefined }))).toThrow();
    expect(() => OtpChallengeMapper.toRevisedEntity(new OtpChallengeModel({ ...persisted, subjectType: OtpSubjectType.USER }))).toThrow();
  });

  it("rejects plaintext candidates and duplicate retained request correlations", async () => {
    const entity = reserved();
    const persisted = OtpChallengeMapper.toRevisedPersistence(entity);
    const plaintext = new OtpChallengeModel({ ...persisted, pendingDelivery: { ...persisted.pendingDelivery, otpHash: "123456" } });
    await expect(plaintext.validate()).rejects.toThrow();
    expect(() => OtpChallengeMapper.toRevisedPersistence({ ...entity,
      issueHistory: [...entity.issueHistory, ...entity.issueHistory] })).toThrow();
  });

  it("declares both legacy and revised unique indexes and keeps sensitive fields excluded", () => {
    const indexes = OtpChallengeModel.schema.indexes();
    expect(indexes).toEqual(expect.arrayContaining([
      [{ subjectType: 1, subjectId: 1, purpose: 1, channel: 1 }, expect.objectContaining({ name: "uq_otp_live_challenge_channel", unique: true })],
      [{ subjectType: 1, subjectId: 1, purpose: 1, channel: 1, bindingDigest: 1 }, expect.objectContaining({
        name: "uq_otp_operation_binding_v2", unique: true, partialFilterExpression: { policyVersion: 2 },
      })],
      [{ purgeAt: 1 }, expect.objectContaining({ name: "ttl_otp_challenges", expireAfterSeconds: 0 })],
    ]));
    for (const path of ["otpHash", "bindingDigest", "pendingDelivery", "issueHistory"]) {
      expect(OtpChallengeModel.schema.path(path).options.select).toBe(false);
    }
  });
});

type Bucket = NonNullable<Awaited<ReturnType<IOtpRateLimitRepository["findByScope"]>>>;
type Key = Parameters<IOtpRateLimitRepository["findByScope"]>[0];

function rateFixture() {
  let rows = new Map<string, Bucket>();
  const security = new NodeOtpSecurityService(secretDigest);
  const context = { transactionId: "unit-otp" };
  const keyOf = ({ scopeType, scopeKey, limitType }: Key) => JSON.stringify([scopeType, scopeKey, limitType]);
  const repository: IOtpRateLimitRepository = {
    async findByScope(key) { return rows.get(keyOf(key)) ?? null; },
    async compareAndSet(key, expected, next) {
      if ((rows.get(keyOf(key)) ?? null) !== expected) return false;
      rows.set(keyOf(key), { ...key, ...next, id, createdAt: start, updatedAt: start });
      return true;
    },
  };
  const limits = new OtpRateLimits(repository, security);
  async function send(bound: RevisedBoundOtpOperation, now: Date, accepted = true) {
    const before = structuredClone(rows);
    try {
      return await limits.reserveRevisedCandidate(bound, now, context, async () => accepted ? reserved(bound, now) : null);
    } catch (error) {
      rows = before;
      throw error;
    }
  }
  function destinationHour() {
    return rows.get(keyOf({ scopeType: OtpRateLimitScope.DESTINATION, limitType: OtpRateLimitType.HOURLY_SEND,
      scopeKey: security.hashRateLimitScope(OtpRateLimitScope.DESTINATION, phone) }))?.eventTimestamps.length ?? 0;
  }
  async function wrongAttempt(bound: RevisedBoundOtpOperation, now: Date) {
    const before = structuredClone(rows);
    try {
      const checked = await limits.checkRevisedVerification(bound, now, context);
      await limits.recordVerificationFailure(checked, now, context);
    } catch (error) {
      rows = before;
      throw error;
    }
  }
  return { send, destinationHour, wrongAttempt };
}

describe("revised persistent rate policy", () => {
  it("shares the exact rolling phone limit across all three purposes", async () => {
    const f = rateFixture();
    const purposes = [OtpPurpose.STUDENT_REGISTRATION, OtpPurpose.FORGOT_PASSWORD, OtpPurpose.CHANGE_PHONE_NUMBER] as const;
    for (let i = 0; i < 5; i++) {
      await f.send(operation(String(i).repeat(24), purposes[i % purposes.length]), new Date(start.getTime() + i * 60_000));
    }
    const next = operation("f".repeat(24), OtpPurpose.FORGOT_PASSWORD);
    await expect(f.send(next, new Date(start.getTime() + OTP_CONFIG.HOURLY_SEND_WINDOW_MS - 1)))
      .rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
    expect(f.destinationHour()).toBe(5);
    await expect(f.send(next, new Date(start.getTime() + OTP_CONFIG.HOURLY_SEND_WINDOW_MS))).resolves.toBeDefined();
    expect(f.destinationHour()).toBe(5);
  });

  it("rolls back reserved budget when a candidate loses its conditional reservation", async () => {
    const f = rateFixture();
    const bound = operation(id, OtpPurpose.STUDENT_REGISTRATION);
    await expect(f.send(bound, start, false)).rejects.toMatchObject({ errorCode: ErrorCode.OTP_CONFLICT });
    expect(f.destinationHour()).toBe(0);
    await f.send(bound, start);
    expect(f.destinationHour()).toBe(1);
  });

  it("rejects noncanonical destinations before touching the budget", async () => {
    const f = rateFixture();
    await expect(f.send({ ...operation(id, OtpPurpose.STUDENT_REGISTRATION), destination: "9876543210" }, start))
      .rejects.toMatchObject({ errorCode: ErrorCode.OTP_INVALID });
    expect(f.destinationHour()).toBe(0);
  });

  it("enforces resend cooldown and five sends per cycle without weakening the phone-hour limit", async () => {
    const f = rateFixture();
    const bound = operation(id, OtpPurpose.STUDENT_REGISTRATION);
    await f.send(bound, start);
    await expect(f.send(bound, new Date(start.getTime() + OTP_CONFIG.RESEND_COOLDOWN_MS - 1)))
      .rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
    for (let i = 1; i < OTP_CONFIG.MAX_SENDS_PER_CYCLE; i++) {
      await f.send(bound, new Date(start.getTime() + i * OTP_CONFIG.RESEND_COOLDOWN_MS));
    }
    const recoveryEnd = (OTP_CONFIG.MAX_SENDS_PER_CYCLE - 1) * OTP_CONFIG.RESEND_COOLDOWN_MS + OTP_CONFIG.RECOVERY_PERIOD_MS;
    await expect(f.send(bound, new Date(start.getTime() + recoveryEnd - 1)))
      .rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
    await expect(f.send(bound, new Date(start.getTime() + recoveryEnd)))
      .rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
    await expect(f.send(bound, new Date(start.getTime() + OTP_CONFIG.HOURLY_SEND_WINDOW_MS))).resolves.toBeDefined();
  });

  it("retains the account-hour safeguard when different proposed phone numbers and subjects are used", async () => {
    const f = rateFixture();
    const accounts = (i: number): RevisedBoundOtpOperation => ({
      ...operation(i.toString(16).padStart(24, "0"), OtpPurpose.CHANGE_PHONE_NUMBER),
      destination: `+9198765432${String(i).padStart(2, "0")}`,
      clientIp: `127.0.0.${i + 1}`,
    });
    for (let i = 0; i < OTP_CONFIG.MAX_HOURLY_SENDS_PER_DESTINATION; i++) {
      await f.send(accounts(i), new Date(start.getTime() + i * OTP_CONFIG.RESEND_COOLDOWN_MS));
    }
    await expect(f.send(accounts(OTP_CONFIG.MAX_HOURLY_SENDS_PER_DESTINATION), new Date(start.getTime() + 20 * 60_000)))
      .rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
  });

  it("enforces twenty sends in the exact rolling daily window", async () => {
    const f = rateFixture();
    for (let i = 0; i < OTP_CONFIG.MAX_DAILY_SENDS_PER_DESTINATION; i++) {
      const offset = Math.floor(i / 5) * OTP_CONFIG.HOURLY_SEND_WINDOW_MS + (i % 5) * OTP_CONFIG.RESEND_COOLDOWN_MS;
      await f.send(operation(i.toString(16).padStart(24, "0"), OtpPurpose.STUDENT_REGISTRATION), new Date(start.getTime() + offset));
    }
    const next = operation("f".repeat(24), OtpPurpose.FORGOT_PASSWORD);
    await expect(f.send(next, new Date(start.getTime() + OTP_CONFIG.DAILY_SEND_WINDOW_MS - 1)))
      .rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
    await expect(f.send(next, new Date(start.getTime() + OTP_CONFIG.DAILY_SEND_WINDOW_MS))).resolves.toBeDefined();
  });

  it("shares the aggregate incorrect-attempt limit across purposes for the exact thirty-minute window", async () => {
    const f = rateFixture();
    const registration = operation(id, OtpPurpose.STUDENT_REGISTRATION);
    const recovery = operation("d".repeat(24), OtpPurpose.FORGOT_PASSWORD);
    for (let attempt = 0; attempt < OTP_CONFIG.MAX_AGGREGATE_INCORRECT_ATTEMPTS; attempt++) {
      await f.wrongAttempt(attempt % 2 === 0 ? registration : recovery, start);
    }
    const change = operation("e".repeat(24), OtpPurpose.CHANGE_PHONE_NUMBER);
    await expect(f.wrongAttempt(change, new Date(start.getTime() + OTP_CONFIG.AGGREGATE_INCORRECT_ATTEMPTS_WINDOW_MS - 1)))
      .rejects.toMatchObject({ errorCode: ErrorCode.RATE_LIMIT_EXCEEDED });
    await expect(f.wrongAttempt(change, new Date(start.getTime() + OTP_CONFIG.AGGREGATE_INCORRECT_ATTEMPTS_WINDOW_MS))).resolves.toBeUndefined();
  });
});
