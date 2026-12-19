import "reflect-metadata";
import { isDeepStrictEqual } from "node:util";

import { env } from "../src/config/env.config.js";

import {
  connectDatabase,
  disconnectDatabase,
} from "../src/infrastructure/database/mongodb/connection.js";

import { registerDependencies } from "../src/di/register-dependencies.js";

import { diContainer } from "../src/di/container.js";

import { DI_TOKENS } from "../src/di/tokens.js";

import { AdminSeeder } from "../src/infrastructure/database/seeders/admin.seeder.js";

import { logger } from "../src/infrastructure/logger/logger.js";

import { UserModel } from "../src/modules/auth/infrastructure/models/user.model.js";

import {
  SuccessMessage,
  ErrorMessage,
} from "../src/shared/constants/enums/index.js";

import {
  AppError,
  ValidationError,
} from "../src/shared/errors/index.js";

import type { IUserRepository } from "../src/modules/auth/domain/repositories/user.repository.interface.js";

import type { IPasswordService } from "../src/modules/auth/domain/services/password.service.interface.js";

const createAdmin = async (): Promise<void> => {
  try {
    // Validate seeder credentials before connecting

    if (!env.SUPER_ADMIN_EMAIL || !env.SUPER_ADMIN_PASSWORD) {
      throw new ValidationError(
        ErrorMessage.SUPER_ADMIN_CREDENTIALS_REQUIRED,
      );
    }

    // Connect to MongoDB

    await connectDatabase();

    // Production indexes are installed through the controlled migration, never by the seeder.
    if (env.NODE_ENV === "production") {
      const indexes = await UserModel.collection.indexes();
      const hasEmailIndex = indexes.some((index) =>
        index.name === "uq_users_email" && index.unique === true &&
        isDeepStrictEqual(index.key, { email: 1 }) &&
        isDeepStrictEqual(index.partialFilterExpression, { email: { $type: "string" } }),
      );
      if (!hasEmailIndex) throw new ValidationError(ErrorMessage.USER_EMAIL_INDEX_REQUIRED);
    } else {
      await UserModel.createIndexes();
    }

    // Register application dependencies

    registerDependencies();

    // Resolve User Repository

    const userRepository =
      diContainer.resolve<IUserRepository>(
        DI_TOKENS.AUTH.USER_REPOSITORY,
      );

    // Resolve Password Service

    const passwordService =
      diContainer.resolve<IPasswordService>(
        DI_TOKENS.AUTH.PASSWORD_SERVICE,
      );

    // Initialize Super Admin Seeder

    const adminSeeder = new AdminSeeder(
      userRepository,
      passwordService,
    );

    // Execute Super Admin Seeder

    await adminSeeder.execute();

    logger.info(
      SuccessMessage.SUPER_ADMIN_SEED_COMPLETED,
    );

    process.exitCode = 0;
  } catch (error: unknown) {
    // Handle known application errors

    if (error instanceof AppError) {
      logger.error(
        ErrorMessage.SUPER_ADMIN_SEED_FAILED,
        {
          errorCode: error.errorCode,
          message: error.message,
        },
      );
    } else {
      // Avoid exposing sensitive database error details

      logger.error(
        ErrorMessage.SUPER_ADMIN_SEED_FAILED,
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
    // Always disconnect MongoDB

    try {
      await disconnectDatabase();
    } catch {
      logger.error(
        "Failed to disconnect database after seeding",
      );

      process.exitCode = 1;
    }
  }
};

void createAdmin();
