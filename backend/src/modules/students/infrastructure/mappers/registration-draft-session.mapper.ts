import { Types, type HydratedDocument } from "mongoose";

import { ErrorMessage } from "../../../../shared/constants/enums/index.js";
import type { IRegistrationDraftSession } from "../../domain/entities/registration-draft-session.entity.js";
import type { IRegistrationDraftSessionModel } from "../models/registration-draft-session.model.js";

export class RegistrationDraftSessionMapper {
  static toEntity(document: HydratedDocument<IRegistrationDraftSessionModel>): IRegistrationDraftSession {
    if (typeof document.credentialHash !== "string") {
      throw new Error(ErrorMessage.INVALID_REQUEST);
    }

    return {
      id: document._id.toHexString(),
      draftId: document.draftId.toHexString(),
      credentialHash: document.credentialHash,
      scope: document.scope,
      expiresAt: document.expiresAt,
      revokedAt: document.revokedAt,
      lastUsedAt: document.lastUsedAt,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
    };
  }

  static toPersistence(entity: IRegistrationDraftSession): IRegistrationDraftSessionModel & { _id: Types.ObjectId } {
    return {
      _id: new Types.ObjectId(entity.id),
      draftId: new Types.ObjectId(entity.draftId),
      credentialHash: entity.credentialHash,
      scope: entity.scope,
      expiresAt: entity.expiresAt,
      revokedAt: entity.revokedAt,
      lastUsedAt: entity.lastUsedAt,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    };
  }
}
