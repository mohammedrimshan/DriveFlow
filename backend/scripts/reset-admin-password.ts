import "reflect-metadata";

import { env } from "../src/config/env.config.js";

import {
  connectDatabase,
  disconnectDatabase,
} from "../src/infrastructure/database/mongodb/connection.js";

import { registerDependencies } from "../src/di/register-dependencies.js";
import { diContainer } from "../src/di/container.js";
import { DI_TOKENS } from "../src/di/tokens.js";

import { logger } from "../src/infrastructure/logger/logger.js";

import {
  UserRole,
  SuccessMessage,
  ErrorMessage,
} from "../src/shared/constants/enums/index.js";

import {
  AppError,
  ValidationError,
  NotFoundError,
  ConflictError,
} from "../src/shared/errors/index.js";

import type { IUserRepository } from "../src/modules/auth/domain/repositories/user.repository.interface.js";

import type { ISessionRepository } from "../src/modules/auth/domain/repositories/session.repository.interface.js";

import type { IPasswordService } from "../src/modules/auth/domain/services/password.service.interface.js";
import type { ITransactionManager } from "../src/shared/interfaces/transaction-manager.interface.js";

const resetAdminPassword = async (): Promise<void> => {
  try {
    const email = env.SUPER_ADMIN_EMAIL;
    const newPassword = env.SUPER_ADMIN_PASSWORD;

    // Validate configured credentials

    if (!email || !newPassword) {
      throw new ValidationError(
        ErrorMessage.SUPER_ADMIN_CREDENTIALS_REQUIRED,
      );
    }

    // Connect to MongoDB

    await connectDatabase();

    // Initialize dependency injection

    registerDependencies();

    const userRepository =
      diContainer.resolve<IUserRepository>(
        DI_TOKENS.AUTH.USER_REPOSITORY,
      );

    const sessionRepository =
      diContainer.resolve<ISessionRepository>(
        DI_TOKENS.AUTH.SESSION_REPOSITORY,
      );

    const passwordService =
      diContainer.resolve<IPasswordService>(
        DI_TOKENS.AUTH.PASSWORD_SERVICE,
      );

    const transactions = diContainer.resolve<ITransactionManager>(DI_TOKENS.AUTH.TRANSACTION_MANAGER);

    // Find the existing administrator

    const admin = await userRepository.findByEmail(email);

    if (!admin || admin.role !== UserRole.SUPER_ADMIN) {
      throw new NotFoundError(
        ErrorMessage.SUPER_ADMIN_NOT_FOUND,
      );
    }

    // Prevent password reuse

    const isSamePassword = await passwordService.compare(
      newPassword,
      admin.passwordHash,
    );

    if (isSamePassword) {
      throw new ValidationError(
        ErrorMessage.PASSWORD_REUSE_NOT_ALLOWED,
      );
    }

    // Hash the new password

    const newPasswordHash =
      await passwordService.hash(newPassword);

    await transactions.execute(async (context) => {
      const passwordUpdated = await userRepository.updatePasswordHash(
        admin.id, admin.passwordHash, newPasswordHash, admin.securityVersion, context,
      );

      if (!passwordUpdated) {
        throw new ConflictError(ErrorMessage.PASSWORD_UPDATE_CONFLICT);
      }

      await sessionRepository.revokeAllByUserId(admin.id, new Date(), context);
    });

    logger.info(
      SuccessMessage.SUPER_ADMIN_PASSWORD_RESET,
    );

    process.exitCode = 0;
  } catch (error: unknown) {
    if (error instanceof AppError) {
      logger.error(
        ErrorMessage.SUPER_ADMIN_PASSWORD_RESET_FAILED,
        {
          errorCode: error.errorCode,
          message: error.message,
        },
      );
    } else {
      logger.error(
        ErrorMessage.SUPER_ADMIN_PASSWORD_RESET_FAILED,
        {
          errorName:
            error instanceof Error
              ? error.name
              : "UnknownError",
        },
      );
    }

    process.exitCode = 1;
  } finally {
    try {
      await disconnectDatabase();
    } catch {
      logger.error(
        "Failed to disconnect database after password reset",
      );

      process.exitCode = 1;
    }
  }
};

void resetAdminPassword();
