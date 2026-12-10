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

    // 3. Retrieve the session
    const session =
      await this.sessionRepository.findById(
        payload.sessionId
      );

    if (!session || session.revokedAt) {
      return;
    }

    // 4. Validate session ownership
    if (session.userId !== payload.userId) {
      return;
    }

    // 5. Validate the current refresh token
    const refreshTokenHash =
      this.tokenService.hashRefreshToken(refreshToken);

    if (session.refreshTokenHash !== refreshTokenHash) {
      return;
    }

    // 6. Revoke the session
    await this.sessionRepository.revoke(
      session.id,
      new Date()
    );
  }
}