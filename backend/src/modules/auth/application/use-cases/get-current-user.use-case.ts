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
  IAuthUserDTO,
} from "../dto/auth-response.dto.js";

import {
  AuthResponseMapper,
} from "../mappers/auth-response.mapper.js";

export class GetCurrentUserUseCase {
  constructor(
    private readonly userRepository: IUserRepository
  ) {}

  async execute(
    userId: string
  ): Promise<IAuthUserDTO> {
    const user =
      await this.userRepository.findById(userId);

    if (!user) {
      throw new AppError(
        ErrorMessage.USER_NOT_FOUND,
        HttpStatusCode.UNAUTHORIZED,
        ErrorCode.AUTHENTICATION_ERROR
      );
    }

    if (user.accountStatus === AccountStatus.BLOCKED) {
      throw new AppError(
        ErrorMessage.ACCOUNT_BLOCKED,
        HttpStatusCode.FORBIDDEN,
        ErrorCode.ACCOUNT_BLOCKED
      );
    }

    return AuthResponseMapper.toDTO(user);
  }
}