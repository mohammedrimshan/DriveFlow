import { randomUUID } from "node:crypto";
import type { ITransactionManager } from "../../../../shared/interfaces/transaction-manager.interface.js";
import { isSecurityVersion } from "../../domain/services/security-version.js";

import {
  AccountStatus,
  ErrorMessage,
  ErrorCode,
  HttpStatusCode,
} from "../../../../shared/constants/enums/index.js";

import {
  AppError,
  UnauthorizedError,
} from "../../../../shared/errors/index.js";

import type {
  IUserRepository,
} from "../../domain/repositories/user.repository.interface.js";

import type {
  ISessionRepository,
} from "../../domain/repositories/session.repository.interface.js";

import type {
  IPasswordService,
} from "../../domain/services/password.service.interface.js";

import type {
  ITokenService,
} from "../../domain/services/token.service.interface.js";

import type {
  ILoginDTO,
} from "../dto/login.dto.js";

import type {
  IAuthResponseDTO,
} from "../dto/auth-response.dto.js";

import {
  AuthResponseMapper,
} from "../mappers/auth-response.mapper.js";

export class LoginUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly sessionRepository: ISessionRepository,
    private readonly passwordService: IPasswordService,
    private readonly tokenService: ITokenService,
    private readonly transactions: ITransactionManager,
  ) {}

  async execute(
    data: ILoginDTO
  ): Promise<IAuthResponseDTO> {
    const user = data.email === undefined
      ? await this.userRepository.findByVerifiedStudentPhone(data.phone)
      : await this.userRepository.findByEmail(data.email.trim().toLowerCase());

    if (!user || !isSecurityVersion(user.securityVersion)) {
      throw new UnauthorizedError(
        ErrorMessage.INVALID_CREDENTIALS
      );
    }

    const securityVersion = user.securityVersion;

    // 2. Verify the password
    const isPasswordValid =
      await this.passwordService.compare(
        data.password,
        user.passwordHash
      );

    if (!isPasswordValid) {
      throw new UnauthorizedError(
        ErrorMessage.INVALID_CREDENTIALS
      );
    }

    // 3. Check account status
    if (user.accountStatus === AccountStatus.BLOCKED) {
      throw new AppError(
        ErrorMessage.ACCOUNT_BLOCKED,
        HttpStatusCode.FORBIDDEN,
        ErrorCode.ACCOUNT_BLOCKED
      );
    }

    // 4. Generate a unique session ID
    const sessionId = randomUUID();

    // 5. Generate tokens
    const accessToken =
      this.tokenService.generateAccessToken(
        user.id,
        sessionId
      );

    const refreshToken =
      this.tokenService.generateRefreshToken(
        user.id,
        sessionId
      );

    // 6. Hash the refresh token
    const refreshTokenHash =
      this.tokenService.hashRefreshToken(
        refreshToken.token
      );

    // 7. Update last login timestamp
    const lastLoginAt = new Date();

    await this.transactions.execute(async (context) => {
      const accountIsCurrent = await this.userRepository.updateLastLogin(
        user.id, lastLoginAt, securityVersion, context,
      );
      if (!accountIsCurrent) throw new UnauthorizedError(ErrorMessage.INVALID_CREDENTIALS);

      await this.sessionRepository.create({
        id: sessionId,
        userId: user.id,
        refreshTokenHash,
        securityVersion,
        expiresAt: refreshToken.expiresAt,
        revokedAt: null,
      }, context);
    });

    // 9. Return safe user information and tokens
    return {
      user: AuthResponseMapper.toDTO({
        ...user,
        lastLoginAt,
      }),

      tokens: {
        accessToken: accessToken.token,
        refreshToken: refreshToken.token,
      },
    };
  }
}
