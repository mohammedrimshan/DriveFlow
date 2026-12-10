import {
  UserRole,
} from "../../../../shared/constants/enums/index.js";

import type {
  IRegisterDTO,
} from "../dto/register.dto.js";

import type {
  IAuthUserDTO,
} from "../dto/auth-response.dto.js";

import type {
  RegisterAccountUseCase,
} from "./register-account.use-case.js";

export class RegisterStudentUseCase {
  constructor(
    private readonly registerAccountUseCase:
      RegisterAccountUseCase
  ) {}

  async execute(
    data: IRegisterDTO
  ): Promise<IAuthUserDTO> {
    return this.registerAccountUseCase.execute(
      data,
      UserRole.STUDENT
    );
  }
}