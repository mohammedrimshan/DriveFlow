import {
  UserRole,
  AccountStatus,
  VerificationStatus,
  ErrorMessage,
} from "../../../../shared/constants/enums/index.js";

import {
  ConflictError,
  ValidationError,
} from "../../../../shared/errors/index.js";

import { PASSWORD_CONFIG } from "../../../../config/password.config.js";

import type {
  IUserRepository,
} from "../../domain/repositories/user.repository.interface.js";

import type {
  IPasswordService,
} from "../../domain/services/password.service.interface.js";

import type {
  IRegisterDTO,
} from "../dto/register.dto.js";

import type {
  IAuthUserDTO,
} from "../dto/auth-response.dto.js";

import {
  AuthResponseMapper,
} from "../mappers/auth-response.mapper.js";

type RegistrationRole =
  | UserRole.STAFF
  | UserRole.STUDENT;

export class RegisterAccountUseCase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly passwordService: IPasswordService
  ) {}

  async execute(
    data: IRegisterDTO,
    role: RegistrationRole
  ): Promise<IAuthUserDTO> {
    const email = data.email.trim().toLowerCase();

    this.validateCredentials(email, data.password);

    const existingUser =
      await this.userRepository.findByEmail(email);

    if (existingUser) {
      throw new ConflictError(
        ErrorMessage.EMAIL_ALREADY_EXISTS
      );
    }

    const passwordHash =
      await this.passwordService.hash(data.password);

    const user = await this.userRepository.create({
      email,
      phone: null,

      passwordHash,

      role,

      accountStatus: AccountStatus.ACTIVE,

      verificationStatus:
        VerificationStatus.INCOMPLETE,

      isEmailVerified: false,
      isPhoneVerified: false,

      lastLoginAt: null,
    });

    return AuthResponseMapper.toDTO(user);
  }

  private validateCredentials(
    email: string,
    password: string
  ): void {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(email)) {
      throw new ValidationError(
        ErrorMessage.INVALID_EMAIL
      );
    }

    if (password.length < PASSWORD_CONFIG.MIN_LENGTH) {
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