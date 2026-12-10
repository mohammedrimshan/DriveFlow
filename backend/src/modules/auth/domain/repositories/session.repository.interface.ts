import type { ISession } from "../entities/session.entity.js";

import type {
  IBaseRepository,
} from "../../../../shared/interfaces/base.repository.interface.js";

export type CreateSessionData = Omit<
  ISession,
  "createdAt" | "updatedAt"
>;

export interface ISessionRepository
  extends IBaseRepository<ISession, CreateSessionData> {

  rotateRefreshToken(
    sessionId: string,
    currentTokenHash: string,
    newTokenHash: string,
    expiresAt: Date,
    now: Date
  ): Promise<boolean>;

  revoke(
    sessionId: string,
    revokedAt: Date
  ): Promise<void>;

  revokeAllByUserId(
    userId: string,
    revokedAt: Date
  ): Promise<void>;
}