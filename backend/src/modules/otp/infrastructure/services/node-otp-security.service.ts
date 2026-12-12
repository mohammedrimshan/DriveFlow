import { createHmac, createSecretKey, randomInt, type KeyObject } from "node:crypto";

import { otpHashSecretSchema } from "../../../../config/otp-env.config.js";
import { OTP_CONFIG } from "../../../../config/otp.config.js";
import { compareSha256Digests } from "../../../../infrastructure/security/sha256-digest.js";
import { ErrorMessage, type OtpChannel, type OtpRateLimitScope } from "../../../../shared/constants/enums/index.js";
import type {
  IOtpHashContext,
  IOtpOperationIdentity,
  IOtpSecurityService,
} from "../../domain/services/otp-security.service.interface.js";

function operationParts(identity: IOtpOperationIdentity): readonly string[] {
  return [identity.purpose, identity.channel, identity.subjectType, identity.subjectId, identity.destination];
}

function isOtp(value: string): boolean {
  return typeof value === "string" && value.length === OTP_CONFIG.LENGTH && !/[^0-9]/.test(value);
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

  hashRateLimitScope(scope: OtpRateLimitScope, identifier: string, channel?: OtpChannel): string {
    if (channel !== undefined) {
      return this.digest(["otp-rate-limit-channel:v1", scope, channel, identifier]);
    }

    return this.digest(["otp-rate-limit:v1", scope, identifier]);
  }

  private digest(parts: readonly string[]): string {
    return createHmac("sha256", this.#key).update(JSON.stringify(parts), "utf8").digest("hex");
  }
}
