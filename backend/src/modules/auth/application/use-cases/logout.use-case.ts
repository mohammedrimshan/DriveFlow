import {
  ErrorCode,
  HttpStatusCode,
} from "../../../../shared/constants/enums/index.js";

import {
  AppError,
} from "../../../../shared/errors/index.js";

import type {
  ISessionRepository,
  SessionRevocationOutcome,
} from "../../domain/repositories/session.repository.interface.js";
import type { IUserRepository } from "../../domain/repositories/user.repository.interface.js";
import { matchesSecurityVersion } from "../../domain/services/security-version.js";

import type {
  ITokenService,
  ITokenPayload,
} from "../../domain/services/token.service.interface.js";

export class LogoutUseCase {
  constructor(
    private readonly sessionRepository: ISessionRepository,
    private readonly tokenService: ITokenService,
    private readonly userRepository: IUserRepository,
  ) {}

  async execute(
    refreshToken?: string
  ): Promise<SessionRevocationOutcome> {

    // 1. No refresh token available
    if (!refreshToken) {
      return "not-active";
    }

    let payload: ITokenPayload;

    // 2. Verify the refresh token
    try {
      payload =
        this.tokenService.verifyRefreshToken(refreshToken);
    } catch (error) {

      // Invalid or expired tokens do not prevent
      // the client from clearing its cookies.
      if (
        error instanceof AppError &&
        error.statusCode === HttpStatusCode.UNAUTHORIZED &&
        (
          error.errorCode === ErrorCode.INVALID_REFRESH_TOKEN ||
          error.errorCode === ErrorCode.REFRESH_TOKEN_EXPIRED
        )
      ) {
        return "not-active";
      }

      throw error;
    }

    const session = await this.sessionRepository.findById(payload.sessionId);
    if (!session) {
      // Unversioned legacy sessions are invisible to authenticated lookup.
      // Preserve current-hash-only revocation for these sessions.
      return this.sessionRepository.revokeByRefreshToken(
        payload.sessionId,
        payload.userId,
        this.tokenService.hashRefreshToken(refreshToken),
        new Date(),
      );
    }

    if (session.userId !== payload.userId || session.revokedAt ||
        session.expiresAt.getTime() <= Date.now()) {
      return "not-active";
    }

    const user = await this.userRepository.findById(payload.userId);
    if (!user || !matchesSecurityVersion(session.securityVersion, user.securityVersion)) {
      return "not-active";
    }

    // A verified, unexpired refresh JWT proves session membership for revocation.
    // Rotation still requires the current refresh hash in its separate operation.
    return this.sessionRepository.revokeVerifiedSession(
      payload.sessionId,
      payload.userId,
      session.securityVersion,
      new Date(),
    );
  }
}
