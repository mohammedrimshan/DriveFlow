import { createHmac, createSecretKey, randomInt, type KeyObject } from "node:crypto";

import { otpHashSecretSchema } from "../../../../config/otp-env.config.js";
import { OTP_CONFIG, REVISED_OTP_VERSIONS } from "../../../../config/otp.config.js";
import { compareSha256Digests } from "../../../../infrastructure/security/sha256-digest.js";
import { ErrorMessage, type OtpChannel, type OtpRateLimitScope } from "../../../../shared/constants/enums/index.js";
import type {
  IOtpHashContext,
  IOtpOperationIdentity,
  IOtpSecurityService,
  RevisedOtpBindingContext,
  RevisedOtpHashContext,
} from "../../domain/services/otp-security.service.interface.js";

const MAX_REPLACEMENT_GENERATION_ATTEMPTS = 10;

function operationParts(identity: IOtpOperationIdentity): readonly string[] {
  return [identity.purpose, identity.channel, identity.subjectType, identity.subjectId, identity.destination];
}

function isOtp(value: string): boolean {
  return typeof value === "string" && value.length === OTP_CONFIG.LENGTH && !/[^0-9]/.test(value);
}

function isDigest(value: string): boolean {
  return typeof value === "string" && value.length === 64 && !/[^a-f0-9]/.test(value);
}

export class NodeOtpSecurityService implements IOtpSecurityService {
  readonly #key: KeyObject;

  constructor(hashSecret: string) {
    if (!otpHashSecretSchema.safeParse(hashSecret).success) {
      throw new Error(ErrorMessage.INVALID_REQUEST);
    }

    this.#key = createSecretKey(Buffer.from(hashSecret, "hex"));
  }

  generateOtp(): string {
    return randomInt(10 ** OTP_CONFIG.LENGTH).toString().padStart(OTP_CONFIG.LENGTH, "0");
  }

  generateRegistrationOtps(): { emailOtp: string; smsOtp: string } {
    const emailOtp = this.generateOtp();
    // Uniformly select from all codes except the email code.
    const candidate = randomInt(10 ** OTP_CONFIG.LENGTH - 1);
    const smsValue = candidate >= Number(emailOtp) ? candidate + 1 : candidate;
    return { emailOtp, smsOtp: smsValue.toString().padStart(OTP_CONFIG.LENGTH, "0") };
  }

  hashOtp(otp: string, context: IOtpHashContext): string {
    if (!isOtp(otp)) {
      throw new Error(ErrorMessage.INVALID_OTP);
    }

    return this.digest(["otp-code:v2", context.challengeId, ...operationParts(context), otp]);
  }

  verifyOtp(otp: string, context: IOtpHashContext, expectedHash: string | null): boolean {
    return isOtp(otp) && compareSha256Digests(this.hashOtp(otp, context), expectedHash);
  }

  hashOperationBinding(identity: IOtpOperationIdentity, operation: readonly [string, ...string[]]): string {
    return this.digest(["otp-operation:v2", ...operationParts(identity), ...operation]);
  }

  hashRevisedOperationBinding(context: RevisedOtpBindingContext): string {
    if (context.bindingVersion !== REVISED_OTP_VERSIONS.BINDING) throw new Error(ErrorMessage.INVALID_REQUEST);
    return this.digest(["otp-operation:v3", ...operationParts(context), context.sessionId,
      context.accountId, context.securityVersion, context.operationBindingRevision,
      context.authorizationExpiresAt.toISOString()]);
  }

  hashRevisedOtp(otp: string, context: RevisedOtpHashContext): string {
    if (!isOtp(otp) || context.bindingVersion !== REVISED_OTP_VERSIONS.BINDING ||
      !Number.isSafeInteger(context.generation) || context.generation < 1 ||
      !isDigest(context.bindingDigest) || typeof context.challengeId !== "string" ||
      context.challengeId.length !== 24 || /[^a-f0-9]/.test(context.challengeId)) {
      throw new Error(ErrorMessage.INVALID_OTP);
    }
    return this.digest(["otp-code:v3", context.challengeId, context.generation,
      ...operationParts(context), context.bindingDigest, otp]);
  }

  verifyRevisedOtp(otp: string, context: RevisedOtpHashContext, expectedHash: string | null): boolean {
    return isOtp(otp) && compareSha256Digests(this.hashRevisedOtp(otp, context), expectedHash);
  }

  generateReplacementOtp(current: RevisedOtpHashContext, currentHash: string): string {
    if (!isDigest(currentHash)) throw new Error(ErrorMessage.INVALID_REQUEST);
    // Random collisions are rare. Bound retries so a malfunctioning generator fails closed.
    for (let attempt = 0; attempt < MAX_REPLACEMENT_GENERATION_ATTEMPTS; attempt++) {
      const candidate = this.generateOtp();
      if (!this.verifyRevisedOtp(candidate, current, currentHash)) return candidate;
    }
    throw new Error(ErrorMessage.INVALID_REQUEST);
  }

  hashRevisedRequestCorrelation(bindingDigest: string, requestId: string): string {
    if (!isDigest(bindingDigest) || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId) ||
      requestId.length !== 36) throw new Error(ErrorMessage.INVALID_REQUEST);
    return this.digest(["otp-request:v3", bindingDigest, requestId]);
  }

  hashRevisedDispatchOwner(bindingDigest: string, challengeId: string, generation: number,
    requestIdDigest: string, ownerId: string): string {
    if (!isDigest(bindingDigest) || !isDigest(requestIdDigest) || !isDigest(ownerId) ||
      !Number.isSafeInteger(generation) || generation < 1 || challengeId.length !== 24 || /[^a-f0-9]/.test(challengeId)) {
      throw new Error(ErrorMessage.INVALID_REQUEST);
    }
    return this.digest(["otp-dispatch-owner:v3", bindingDigest, challengeId, generation, requestIdDigest, ownerId]);
  }

  hashRateLimitScope(scope: OtpRateLimitScope, identifier: string, channel?: OtpChannel): string {
    if (channel !== undefined) {
      return this.digest(["otp-rate-limit-channel:v1", scope, channel, identifier]);
    }

    return this.digest(["otp-rate-limit:v1", scope, identifier]);
  }

  private digest(parts: readonly (string | number | null)[]): string {
    return createHmac("sha256", this.#key).update(JSON.stringify(parts), "utf8").digest("hex");
  }
}
