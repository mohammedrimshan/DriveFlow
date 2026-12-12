import type { ISession } from "../entities/session.entity.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";

import type {
  IBaseRepository,
} from "../../../../shared/interfaces/base.repository.interface.js";

export type CreateSessionData = Omit<
  ISession,
  "createdAt" | "updatedAt"
>;

export interface ISessionRepository
  extends IBaseRepository<ISession, CreateSessionData> {

  create(data: CreateSessionData, context?: ITransactionContext): Promise<ISession>;

  rotateRefreshToken(
    sessionId: string,
    currentTokenHash: string,
    newTokenHash: string,
    expiresAt: Date,
    now: Date,
    expectedSecurityVersion: number,
  ): Promise<boolean>;

  revokeByRefreshToken(
    sessionId: string,
    userId: string,
    refreshTokenHash: string,
    revokedAt: Date,
  ): Promise<void>;

  revokeAllByUserId(
    userId: string,
    revokedAt: Date,
    context: ITransactionContext,
  ): Promise<void>;
}
