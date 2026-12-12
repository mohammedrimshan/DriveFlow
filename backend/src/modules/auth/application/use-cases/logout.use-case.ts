import {
  ErrorCode,
  HttpStatusCode,
} from "../../../../shared/constants/enums/index.js";

import {
  AppError,
} from "../../../../shared/errors/index.js";

import type {
  ISessionRepository,
} from "../../domain/repositories/session.repository.interface.js";

import type {
  ITokenService,
  ITokenPayload,
} from "../../domain/services/token.service.interface.js";

export class LogoutUseCase {
  constructor(
    private readonly sessionRepository: ISessionRepository,
    private readonly tokenService: ITokenService
  ) {}

  async execute(
    refreshToken?: string
  ): Promise<void> {

    // 1. No refresh token available
    if (!refreshToken) {
      return;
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
        return;
      }

      throw error;
    }

    // Ownership and the current refresh hash are checked in the revocation write.
    // This also lets a legacy session be revoked without making it eligible for authentication.
    const refreshTokenHash =
      this.tokenService.hashRefreshToken(refreshToken);

    await this.sessionRepository.revokeByRefreshToken(
      payload.sessionId,
      payload.userId,
      refreshTokenHash,
      new Date(),
    );
  }
}
