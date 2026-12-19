import type { HydratedDocument } from "mongoose";

import type { ISession } from "../../domain/entities/session.entity.js";
import type { ISessionModel } from "../models/session.model.js";

export class SessionMapper {
  static toEntity(
    document: HydratedDocument<ISessionModel>
  ): ISession {
    return {
      id: document._id,

      userId: document.userId.toString(),

      refreshTokenHash: document.refreshTokenHash,
      securityVersion: document.securityVersion,

      expiresAt: document.expiresAt,
      revokedAt: document.revokedAt,

      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
    };
  }
}
