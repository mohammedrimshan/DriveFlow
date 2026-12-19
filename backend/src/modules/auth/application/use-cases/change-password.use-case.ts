import {
  AccountStatus,
  ErrorMessage,
  ErrorCode,
  HttpStatusCode,
} from "../../../../shared/constants/enums/index.js";

import {
  AppError,
  ValidationError,
} from "../../../../shared/errors/index.js";

import {
  PASSWORD_CONFIG,
} from "../../../../config/password.config.js";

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
  IChangePasswordDTO,
} from "../dto/change-password.dto.js";
import type { ITransactionManager } from "../../../../shared/interfaces/transaction-manager.interface.js";
import { matchesSecurityVersion } from "../../domain/services/security-version.js";

export class ChangePasswordUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly sessionRepository: ISessionRepository,
    private readonly passwordService: IPasswordService,
    private readonly transactions: ITransactionManager,
  ) {}

  async execute(
    userId: string,
    data: IChangePasswordDTO,
    sessionSecurityVersion: number,
  ): Promise<void> {

    // 1. Retrieve the user
    const user =
      await this.userRepository.findById(userId);

    if (!user) {
      throw new AppError(
        ErrorMessage.USER_NOT_FOUND,
        HttpStatusCode.UNAUTHORIZED,
        ErrorCode.AUTHENTICATION_ERROR
      );
    }

    // 2. Check account status
    if (user.accountStatus === AccountStatus.BLOCKED) {
      throw new AppError(
        ErrorMessage.ACCOUNT_BLOCKED,
        HttpStatusCode.FORBIDDEN,
        ErrorCode.ACCOUNT_BLOCKED
      );
    }

    if (!matchesSecurityVersion(sessionSecurityVersion, user.securityVersion)) {
      throw new AppError(
        ErrorMessage.SESSION_REVOKED, HttpStatusCode.UNAUTHORIZED, ErrorCode.SESSION_REVOKED,
      );
    }

    const currentPasswordHash = user.passwordHash;

    // 3. Verify current password
    const isCurrentPasswordValid =
      await this.passwordService.compare(
        data.currentPassword,
        currentPasswordHash
      );

    if (!isCurrentPasswordValid) {
      throw new ValidationError(
        ErrorMessage.INVALID_CURRENT_PASSWORD
      );
    }

    // 4. Validate the new password
    this.validateNewPassword(data.newPassword);

    // 5. Prevent password reuse
    const isSamePassword =
      await this.passwordService.compare(
        data.newPassword,
        currentPasswordHash
      );

    if (isSamePassword) {
      throw new ValidationError(
        ErrorMessage.PASSWORD_REUSE_NOT_ALLOWED
      );
    }

    // 6. Hash the new password
    const newPasswordHash =
      await this.passwordService.hash(
        data.newPassword
      );

    await this.transactions.execute(async (context) => {
      const isUpdated = await this.userRepository.updatePasswordHash(
        user.id, currentPasswordHash, newPasswordHash, sessionSecurityVersion, context,
      );

      if (!isUpdated) {
        throw new AppError(
          ErrorMessage.PASSWORD_UPDATE_CONFLICT, HttpStatusCode.CONFLICT, ErrorCode.PASSWORD_UPDATE_CONFLICT,
        );
      }

      await this.sessionRepository.revokeAllByUserId(user.id, new Date(), context);
    });
  }

  private validateNewPassword(
    password: string
  ): void {
    if (
      password.length <
      PASSWORD_CONFIG.MIN_LENGTH
    ) {
      throw new ValidationError(
        ErrorMessage.PASSWORD_TOO_SHORT
      );
    }

    if (
      Buffer.byteLength(password, "utf8") >
      PASSWORD_CONFIG.MAX_BYTES
    ) {
      throw new ValidationError(
        ErrorMessage.PASSWORD_TOO_LONG
      );
    }
  }
}
