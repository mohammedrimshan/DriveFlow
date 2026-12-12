import type {
  OtpRateLimitScope,
  OtpRateLimitType,
} from "../../../../shared/constants/enums/index.js";

export interface IOtpRateLimit {
  id: string;
  scopeType: OtpRateLimitScope;
  scopeKey: string;
  limitType: OtpRateLimitType;
  eventTimestamps: readonly Date[];
  cycleSendCount: number;
  nextAllowedAt: Date | null;
  blockedUntil: Date | null;
  purgeAt: Date;
  createdAt: Date;
  updatedAt: Date;
}
