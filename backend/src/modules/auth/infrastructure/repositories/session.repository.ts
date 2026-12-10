import {
  Types,
  type HydratedDocument,
} from "mongoose";

import { BaseRepository } from "../../../../infrastructure/database/repositories/base.repository.js";

import type { ISession } from "../../domain/entities/session.entity.js";

import type {
  ISessionRepository,
  CreateSessionData,
} from "../../domain/repositories/session.repository.interface.js";

import {
  SessionModel,
  type ISessionModel,
} from "../models/session.model.js";

import { SessionMapper } from "../mappers/session.mapper.js";

export class SessionRepository
  extends BaseRepository<
    ISessionModel,
    ISession,
    CreateSessionData
  >
  implements ISessionRepository
{
  constructor() {
    super(SessionModel);
  }

  protected toEntity(
    document: HydratedDocument<ISessionModel>
  ): ISession {
    return SessionMapper.toEntity(document);
  }

  protected toPersistence(
    data: CreateSessionData
  ): Partial<ISessionModel> {
    return {
      _id: data.id,

      userId: new Types.ObjectId(data.userId),

      refreshTokenHash: data.refreshTokenHash,

      expiresAt: data.expiresAt,
      revokedAt: data.revokedAt,
    };
  }

  async rotateRefreshToken(
    sessionId: string,
    currentTokenHash: string,
    newTokenHash: string,
    expiresAt: Date,
    now: Date
  ): Promise<boolean> {
    const result = await this.model.updateOne(
      {
        _id: sessionId,
        refreshTokenHash: currentTokenHash,
        revokedAt: null,
        expiresAt: {
          $gt: now,
        },
      },
      {
        $set: {
          refreshTokenHash: newTokenHash,
          expiresAt,
        },
      },
      {
        runValidators: true,
      }
    );

    return result.matchedCount === 1;
  }

  async revoke(
    sessionId: string,
    revokedAt: Date
  ): Promise<void> {
    await this.model.updateOne(
      {
        _id: sessionId,
        revokedAt: null,
      },
      {
        $set: {
          revokedAt,
        },
      }
    );
  }

  async revokeAllByUserId(
    userId: string,
    revokedAt: Date
  ): Promise<void> {
    await this.model.updateMany(
      {
        userId: new Types.ObjectId(userId),
        revokedAt: null,
      },
      {
        $set: {
          revokedAt,
        },
      }
    );
  }
}