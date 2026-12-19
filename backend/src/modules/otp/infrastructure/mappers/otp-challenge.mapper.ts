import { Types, type HydratedDocument } from "mongoose";

import { ErrorMessage } from "../../../../shared/constants/enums/index.js";
import type { IOtpChallenge } from "../../domain/entities/otp-challenge.entity.js";
import type { IOtpChallengeModel } from "../models/otp-challenge.model.js";

function challengeValues(challenge: Omit<IOtpChallenge, "id" | "subjectId">) {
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

export class OtpChallengeMapper {
  static toEntity(document: HydratedDocument<IOtpChallengeModel>): IOtpChallenge {
    if (typeof document.bindingDigest !== "string" ||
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
    return {
      ...challengeValues(entity),
      _id: new Types.ObjectId(entity.id),
      subjectId: new Types.ObjectId(entity.subjectId),
    };
  }
}
