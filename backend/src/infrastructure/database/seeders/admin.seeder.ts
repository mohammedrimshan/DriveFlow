import { env } from "../../../config/env.config.js";

import {
  AccountStatus,
  VerificationStatus,
  UserRole,
  SuccessMessage,
  ErrorMessage,
} from "../../../shared/constants/enums/index.js";

import {
  ValidationError,
  ConflictError,
} from "../../../shared/errors/index.js";

import type { IUserRepository } from "../../../modules/auth/domain/repositories/user.repository.interface.js";

import type { IPasswordService } from "../../../modules/auth/domain/services/password.service.interface.js";

import { logger } from "../../logger/logger.js";

export class AdminSeeder {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly passwordService: IPasswordService,
  ) {}

  async execute(): Promise<void> {
    const email = env.SUPER_ADMIN_EMAIL;
    const password = env.SUPER_ADMIN_PASSWORD;

    // Validate required seeder credentials

    if (!email || !password) {
      throw new ValidationError(
        ErrorMessage.SUPER_ADMIN_CREDENTIALS_REQUIRED,
      );
    }

    // Check whether the configured email already exists

    const existingUser =
      await this.userRepository.findByEmail(email);

    if (existingUser) {
      // Prevent automatic promotion of another user role

      if (existingUser.role !== UserRole.SUPER_ADMIN) {
        throw new ConflictError(
          ErrorMessage.SUPER_ADMIN_EMAIL_CONFLICT,
        );
      }

      // Preserve the existing Super Admin account

      logger.info(
        SuccessMessage.SUPER_ADMIN_ALREADY_EXISTS,
      );

      return;
    }

    // Hash the Super Admin password

    const passwordHash =
      await this.passwordService.hash(password);

    // Create the Super Admin account

    await this.userRepository.create({
      email,
      phone: null,
      passwordHash,
      role: UserRole.SUPER_ADMIN,
      accountStatus: AccountStatus.ACTIVE,
      verificationStatus: VerificationStatus.APPROVED,
      isEmailVerified: false,
      isPhoneVerified: false,
      lastLoginAt: null,
    });

    logger.info(
      SuccessMessage.SUPER_ADMIN_CREATED,
    );
  }
}