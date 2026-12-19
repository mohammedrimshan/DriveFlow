import {
  Types,
  type HydratedDocument,
} from "mongoose";

import { BaseRepository } from "../../../../infrastructure/database/repositories/base.repository.js";
import { getMongoSession } from "../../../../infrastructure/database/mongodb/mongo-transaction-context.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import { isSecurityVersion } from "../../domain/services/security-version.js";

import type { ISession } from "../../domain/entities/session.entity.js";

import type {
  ISessionRepository,
  CreateSessionData,
  SessionRevocationOutcome,
} from "../../domain/repositories/session.repository.interface.js";
import { ErrorMessage } from "../../../../shared/constants/enums/index.js";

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
      securityVersion: data.securityVersion,

      expiresAt: data.expiresAt,
      revokedAt: data.revokedAt,
    };
  }

  override async create(data: CreateSessionData, context?: ITransactionContext): Promise<ISession> {
    const document = new this.model(this.toPersistence(data));
    return this.toEntity(await document.save({ session: getMongoSession(context, this.model.db) }));
  }

  override async findById(id: string): Promise<ISession | null> {
    const document = await this.model.findById(id)
      .session(getMongoSession(undefined, this.model.db)).exec();
    return document !== null && isSecurityVersion(document.securityVersion) ? this.toEntity(document) : null;
  }

  async rotateRefreshToken(
    sessionId: string,
    currentTokenHash: string,
    newTokenHash: string,
    expiresAt: Date,
    now: Date,
    expectedSecurityVersion: number,
  ): Promise<boolean> {
    if (!isSecurityVersion(expectedSecurityVersion)) return false;

    const result = await this.model.updateOne(
      {
        _id: sessionId,
        refreshTokenHash: currentTokenHash,
        securityVersion: expectedSecurityVersion,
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
    ).session(getMongoSession(undefined, this.model.db)).exec();

    return result.matchedCount === 1;
  }

  async revokeByRefreshToken(
    sessionId: string,
    userId: string,
    refreshTokenHash: string,
    revokedAt: Date,
  ): Promise<SessionRevocationOutcome> {
    if (!Types.ObjectId.isValid(userId)) return "not-active";

    const result = await this.model.updateOne(
      {
        _id: sessionId,
        userId: new Types.ObjectId(userId),
        refreshTokenHash,
        revokedAt: null,
      },
      {
        $set: {
          revokedAt,
        },
      }
    ).session(getMongoSession(undefined, this.model.db)).exec();
    if (!result.acknowledged) throw new Error(ErrorMessage.INTERNAL_SERVER_ERROR);

    return result.matchedCount === 1 ? "revoked" : "not-active";
  }

  async revokeVerifiedSession(
    sessionId: string,
    userId: string,
    expectedSecurityVersion: number,
    revokedAt: Date,
  ): Promise<SessionRevocationOutcome> {
    if (!Types.ObjectId.isValid(userId) || !isSecurityVersion(expectedSecurityVersion)) {
      return "not-active";
    }

    const result = await this.model.updateOne(
      {
        _id: sessionId,
        userId: new Types.ObjectId(userId),
        securityVersion: expectedSecurityVersion,
        revokedAt: null,
        expiresAt: { $gt: revokedAt },
      },
      {
        $set: { revokedAt },
      },
    ).session(getMongoSession(undefined, this.model.db)).exec();

    if (!result.acknowledged) throw new Error(ErrorMessage.INTERNAL_SERVER_ERROR);
    return result.matchedCount === 1 ? "revoked" : "not-active";
  }

  async revokeAllByUserId(
    userId: string,
    revokedAt: Date,
    context: ITransactionContext,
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
    ).session(getMongoSession(context, this.model.db)).exec();
  }
}
