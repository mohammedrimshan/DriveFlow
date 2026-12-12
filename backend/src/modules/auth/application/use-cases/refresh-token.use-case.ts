import {
  AccountStatus,
  ErrorMessage,
  ErrorCode,
  HttpStatusCode,
} from "../../../../shared/constants/enums/index.js";

import {
  AppError,
} from "../../../../shared/errors/index.js";

import type {
  IUserRepository,
} from "../../domain/repositories/user.repository.interface.js";

import type {
  ISessionRepository,
} from "../../domain/repositories/session.repository.interface.js";

import type {
  ITokenService,
} from "../../domain/services/token.service.interface.js";

import type {
  IAuthResponseDTO,
} from "../dto/auth-response.dto.js";

import {
  AuthResponseMapper,
} from "../mappers/auth-response.mapper.js";
import { matchesSecurityVersion } from "../../domain/services/security-version.js";

export class RefreshTokenUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly sessionRepository: ISessionRepository,
    private readonly tokenService: ITokenService
  ) {}

  async execute(
    refreshToken: string
  ): Promise<IAuthResponseDTO> {

    // 1. Verify the refresh token
    const payload =
      this.tokenService.verifyRefreshToken(refreshToken);

    // 2. Retrieve the session
    const session =
      await this.sessionRepository.findById(
        payload.sessionId
      );

    if (!session) {
      throw new AppError(
        ErrorMessage.SESSION_NOT_FOUND,
        HttpStatusCode.UNAUTHORIZED,
        ErrorCode.SESSION_NOT_FOUND
      );
    }

    // 3. Validate session ownership
    if (session.userId !== payload.userId) {
      throw new AppError(
        ErrorMessage.INVALID_REFRESH_TOKEN,
        HttpStatusCode.UNAUTHORIZED,
        ErrorCode.INVALID_REFRESH_TOKEN
      );
    }

    // 4. Check session revocation
    if (session.revokedAt) {
      throw new AppError(
        ErrorMessage.SESSION_REVOKED,
        HttpStatusCode.UNAUTHORIZED,
        ErrorCode.SESSION_REVOKED
      );
    }

    // 5. Check session expiry
    if (session.expiresAt.getTime() <= Date.now()) {
      throw new AppError(
        ErrorMessage.SESSION_EXPIRED,
        HttpStatusCode.UNAUTHORIZED,
        ErrorCode.SESSION_EXPIRED
      );
    }

    // 6. Hash the incoming refresh token
    const currentTokenHash =
      this.tokenService.hashRefreshToken(refreshToken);

    // 7. Validate the current token hash
    if (session.refreshTokenHash !== currentTokenHash) {
      throw new AppError(
        ErrorMessage.INVALID_REFRESH_TOKEN,
        HttpStatusCode.UNAUTHORIZED,
        ErrorCode.INVALID_REFRESH_TOKEN
      );
    }

    // 8. Retrieve the current user
    const user =
      await this.userRepository.findById(payload.userId);

    if (!user) {
      throw new AppError(
        ErrorMessage.USER_NOT_FOUND,
        HttpStatusCode.UNAUTHORIZED,
        ErrorCode.AUTHENTICATION_ERROR
      );
    }

    // 9. Check account status
    if (user.accountStatus === AccountStatus.BLOCKED) {
      throw new AppError(
        ErrorMessage.ACCOUNT_BLOCKED,
        HttpStatusCode.FORBIDDEN,
        ErrorCode.ACCOUNT_BLOCKED
      );
    }

    if (!matchesSecurityVersion(session.securityVersion, user.securityVersion)) {
      throw new AppError(
        ErrorMessage.SESSION_REVOKED, HttpStatusCode.UNAUTHORIZED, ErrorCode.SESSION_REVOKED,
      );
    }

    // 10. Generate new access token
    const newAccessToken =
      this.tokenService.generateAccessToken(
        user.id,
        session.id
      );

    // 11. Generate new refresh token
    const newRefreshToken =
      this.tokenService.generateRefreshToken(
        user.id,
        session.id
      );

    // 12. Hash the new refresh token
    const newTokenHash =
      this.tokenService.hashRefreshToken(
        newRefreshToken.token
      );

    // 13. Atomically rotate the refresh token
    const isRotated =
      await this.sessionRepository.rotateRefreshToken(
        session.id,
        currentTokenHash,
        newTokenHash,
        newRefreshToken.expiresAt,
        new Date(),
        session.securityVersion,
      );

    if (!isRotated) {
      throw new AppError(
        ErrorMessage.INVALID_REFRESH_TOKEN,
        HttpStatusCode.UNAUTHORIZED,
        ErrorCode.INVALID_REFRESH_TOKEN
      );
    }

    // 14. Return safe authentication response
    return {
      user: AuthResponseMapper.toDTO(user),

      tokens: {
        accessToken: newAccessToken.token,
        refreshToken: newRefreshToken.token,
      },
    };
  }
}
