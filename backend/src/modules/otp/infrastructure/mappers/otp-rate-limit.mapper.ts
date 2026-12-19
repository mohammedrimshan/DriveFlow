import { Types, type HydratedDocument } from "mongoose";

import { ErrorMessage } from "../../../../shared/constants/enums/index.js";
import type { IOtpRateLimit } from "../../domain/entities/otp-rate-limit.entity.js";
import type { IOtpRateLimitModel } from "../models/otp-rate-limit.model.js";

function rateLimitValues(rateLimit: Omit<IOtpRateLimit, "id">): IOtpRateLimitModel {
  return {
    scopeType: rateLimit.scopeType,
    scopeKey: rateLimit.scopeKey,
    limitType: rateLimit.limitType,
    eventTimestamps: [...rateLimit.eventTimestamps],
    cycleSendCount: rateLimit.cycleSendCount,
    nextAllowedAt: rateLimit.nextAllowedAt,
    blockedUntil: rateLimit.blockedUntil,
    purgeAt: rateLimit.purgeAt,
    createdAt: rateLimit.createdAt,
    updatedAt: rateLimit.updatedAt,
  };
}

export class OtpRateLimitMapper {
  static toEntity(document: HydratedDocument<IOtpRateLimitModel>): IOtpRateLimit {
    if (typeof document.scopeKey !== "string") {
      throw new Error(ErrorMessage.INVALID_REQUEST);
    }

    return { id: document._id.toHexString(), ...rateLimitValues(document) };
  }

  static toPersistence(entity: IOtpRateLimit): IOtpRateLimitModel & { _id: Types.ObjectId } {
    return { _id: new Types.ObjectId(entity.id), ...rateLimitValues(entity) };
  }
}
