import { Types, type HydratedDocument } from "mongoose";

import { OTP_CONFIG, REVISED_OTP_VERSIONS } from "../../../../config/otp.config.js";
import { ErrorMessage, OtpChannel, OtpPurpose, OtpStatus, OtpSubjectType } from "../../../../shared/constants/enums/index.js";
import { normalizeIndianMobile } from "../../../../shared/validators/indian-mobile.validator.js";
import type { IOtpChallenge, IRevisedOtpChallenge } from "../../domain/entities/otp-challenge.entity.js";
import type { RevisedOtpOperationIdentity } from "../../domain/services/otp-security.service.interface.js";
import type { IOtpChallengeModel, IRevisedOtpChallengeModel } from "../models/otp-challenge.model.js";

function challengeValues(challenge: Omit<IOtpChallenge, "id" | "subjectId" | "policyVersion" | "bindingVersion">) {
  return {
    purpose: challenge.purpose,
    channel: challenge.channel,
    destination: challenge.destination,
    subjectType: challenge.subjectType,
    bindingDigest: challenge.bindingDigest,
    otpHash: challenge.otpHash,
    status: challenge.status,
    failedAttempts: challenge.failedAttempts,
    deliveryInformation: challenge.deliveryInformation === null ? null : {
      providerMessageId: challenge.deliveryInformation.providerMessageId,
      acceptedAt: challenge.deliveryInformation.acceptedAt,
      failedAt: challenge.deliveryInformation.failedAt,
    },
    deliveryExpiresAt: challenge.deliveryExpiresAt,
    expiresAt: challenge.expiresAt,
    verifiedAt: challenge.verifiedAt,
    proofExpiresAt: challenge.proofExpiresAt,
    consumedAt: challenge.consumedAt,
    purgeAt: challenge.purgeAt,
    createdAt: challenge.createdAt,
    updatedAt: challenge.updatedAt,
  };
}

function revisedIdentity(challenge: Pick<IOtpChallenge, "channel" | "purpose" | "subjectType" | "subjectId" | "destination">): RevisedOtpOperationIdentity {
  const { purpose, subjectType, channel, subjectId, destination } = challenge;
  if (channel === OtpChannel.SMS && normalizeIndianMobile(destination) === destination) {
    const common = { channel: OtpChannel.SMS as const, subjectId, destination };
    if (purpose === OtpPurpose.STUDENT_REGISTRATION && subjectType === OtpSubjectType.REGISTRATION_DRAFT) {
      return { ...common, purpose, subjectType };
    }
    if (purpose === OtpPurpose.FORGOT_PASSWORD && subjectType === OtpSubjectType.PASSWORD_RECOVERY_SESSION) {
      return { ...common, purpose, subjectType };
    }
    if (purpose === OtpPurpose.CHANGE_PHONE_NUMBER && subjectType === OtpSubjectType.PROFILE_CHANGE_REQUEST) {
      return { ...common, purpose, subjectType };
    }
  }
  throw new Error(ErrorMessage.INVALID_REQUEST);
}

function isLegacyPurpose(purpose: OtpPurpose): boolean {
  return purpose !== OtpPurpose.STUDENT_REGISTRATION && purpose !== OtpPurpose.FORGOT_PASSWORD &&
    purpose !== OtpPurpose.CHANGE_PHONE_NUMBER;
}

function integer(value: unknown, minimum: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= minimum;
}

const digest = /^[a-f0-9]{64}$/;

function isLegacyDigest(value: unknown): value is string {
  return typeof value === "string" && value.length === 64 && !/[^a-f0-9]/.test(value);
}

function assertRevisedState(challenge: IRevisedOtpChallenge): void {
  const { pendingDelivery, generation, nextGeneration, issueHistory, status, authorizationExpiresAt } = challenge;
  const pendingEntry = issueHistory.find((entry) => entry.outcome === "pending");
  if (challenge.policyVersion !== REVISED_OTP_VERSIONS.POLICY || challenge.bindingVersion !== REVISED_OTP_VERSIONS.BINDING ||
    !integer(generation, 0) || !integer(nextGeneration, 1) || nextGeneration <= generation ||
    !integer(challenge.revision, 1) || !integer(challenge.operationBindingRevision, 0) ||
    !integer(challenge.failedAttempts, 0) || challenge.failedAttempts > OTP_CONFIG.MAX_INCORRECT_ATTEMPTS_PER_CHALLENGE ||
    !digest.test(challenge.bindingDigest) || (challenge.otpHash !== null && !digest.test(challenge.otpHash)) ||
    !Number.isFinite(authorizationExpiresAt.getTime()) || challenge.expiresAt > authorizationExpiresAt ||
    challenge.deliveryExpiresAt > authorizationExpiresAt ||
    (challenge.proofExpiresAt !== null && challenge.proofExpiresAt > authorizationExpiresAt) ||
    challenge.purgeAt.getTime() < authorizationExpiresAt.getTime() + OTP_CONFIG.METADATA_RETENTION_MS ||
    issueHistory.length > OTP_CONFIG.MAX_ISSUE_HISTORY_ENTRIES || issueHistory.length !== nextGeneration - 1 ||
    issueHistory.some((entry, index) => entry.generation !== index + 1 || !digest.test(entry.requestIdDigest)) ||
    new Set(issueHistory.map((entry) => entry.requestIdDigest)).size !== issueHistory.length ||
    issueHistory.filter((entry) => entry.outcome === "pending").length > 1 ||
    (generation > 0 && issueHistory[generation - 1]?.outcome !== "accepted") ||
    (status === OtpStatus.ACTIVE ? generation === 0 || challenge.otpHash === null : challenge.otpHash !== null) ||
    (status === OtpStatus.PENDING_DELIVERY && pendingDelivery === null) ||
    (status === OtpStatus.VERIFIED && (generation === 0 || challenge.proofExpiresAt === null || challenge.verifiedAt === null)) ||
    ((status === OtpStatus.CONSUMED) !== (challenge.consumedAt !== null))) {
    throw new Error(ErrorMessage.INVALID_REQUEST);
  }
  if (pendingDelivery === null) {
    if (pendingEntry) throw new Error(ErrorMessage.INVALID_REQUEST);
    return;
  }
  if ((status !== OtpStatus.PENDING_DELIVERY && status !== OtpStatus.ACTIVE) ||
    !pendingEntry || pendingEntry.generation !== pendingDelivery.generation ||
    pendingEntry.requestIdDigest !== pendingDelivery.requestIdDigest ||
    pendingDelivery.generation <= generation || pendingDelivery.generation !== nextGeneration - 1 ||
    !digest.test(pendingDelivery.dispatchOwnerDigest) || !digest.test(pendingDelivery.otpHash) ||
    pendingDelivery.deliveryExpiresAt <= pendingDelivery.reservedAt || pendingDelivery.deliveryExpiresAt > authorizationExpiresAt) {
    throw new Error(ErrorMessage.INVALID_REQUEST);
  }
}

export class OtpChallengeMapper {
  static toEntity(document: HydratedDocument<IOtpChallengeModel>): IOtpChallenge {
    if (document.policyVersion !== undefined || document.bindingVersion !== undefined || !isLegacyPurpose(document.purpose) ||
      typeof document.bindingDigest !== "string" ||
      !document.isSelected("otpHash") ||
      document.otpHash === undefined) {
      throw new Error(ErrorMessage.INVALID_REQUEST);
    }

    return {
      ...challengeValues(document),
      id: document._id.toHexString(),
      subjectId: document.subjectId.toHexString(),
    };
  }

  static toPersistence(entity: IOtpChallenge): IOtpChallengeModel & { _id: Types.ObjectId } {
    if (!isLegacyPurpose(entity.purpose) || entity.policyVersion !== undefined || entity.bindingVersion !== undefined ||
      !isLegacyDigest(entity.bindingDigest) || (entity.otpHash !== null && !isLegacyDigest(entity.otpHash))) {
      throw new Error(ErrorMessage.INVALID_REQUEST);
    }
    return {
      ...challengeValues(entity),
      _id: new Types.ObjectId(entity.id),
      subjectId: new Types.ObjectId(entity.subjectId),
    };
  }

  static toRevisedEntity(document: HydratedDocument<IOtpChallengeModel>): IRevisedOtpChallenge {
    const { policyVersion, bindingVersion, generation, nextGeneration, revision, operationBindingRevision,
      authorizationExpiresAt, pendingDelivery, issueHistory } = document;
    if (policyVersion !== REVISED_OTP_VERSIONS.POLICY || bindingVersion !== REVISED_OTP_VERSIONS.BINDING ||
      !integer(generation, 0) || !integer(nextGeneration, 1) || !integer(revision, 1) ||
      !integer(operationBindingRevision, 0) || !(authorizationExpiresAt instanceof Date) ||
      pendingDelivery === undefined || !Array.isArray(issueHistory) ||
      typeof document.bindingDigest !== "string" || !document.isSelected("otpHash") || document.otpHash === undefined) {
      throw new Error(ErrorMessage.INVALID_REQUEST);
    }
    const identity = revisedIdentity({
      purpose: document.purpose, channel: document.channel, subjectType: document.subjectType,
      subjectId: document.subjectId.toHexString(), destination: document.destination,
    });
    const entity: IRevisedOtpChallenge = {
      ...challengeValues(document), ...identity, id: document._id.toHexString(),
      policyVersion, bindingVersion, generation, nextGeneration, revision, operationBindingRevision, authorizationExpiresAt,
      pendingDelivery: pendingDelivery === null ? null : {
        generation: pendingDelivery.generation, requestIdDigest: pendingDelivery.requestIdDigest,
        dispatchOwnerDigest: pendingDelivery.dispatchOwnerDigest, otpHash: pendingDelivery.otpHash,
        reservedAt: pendingDelivery.reservedAt, deliveryExpiresAt: pendingDelivery.deliveryExpiresAt,
      },
      issueHistory: issueHistory.map(({ generation, requestIdDigest, outcome, occurredAt }) => ({ generation, requestIdDigest, outcome, occurredAt })),
    };
    assertRevisedState(entity);
    return entity;
  }

  static toRevisedPersistence(entity: IRevisedOtpChallenge): IRevisedOtpChallengeModel & { _id: Types.ObjectId } {
    assertRevisedState(entity);
    const { policyVersion, bindingVersion, generation, nextGeneration, revision, operationBindingRevision,
      authorizationExpiresAt, pendingDelivery, issueHistory } = entity;
    return {
      ...challengeValues(entity), ...revisedIdentity(entity),
      _id: new Types.ObjectId(entity.id), subjectId: new Types.ObjectId(entity.subjectId),
      policyVersion, bindingVersion, generation, nextGeneration, revision, operationBindingRevision, authorizationExpiresAt,
      pendingDelivery, issueHistory: [...issueHistory],
    };
  }
}
