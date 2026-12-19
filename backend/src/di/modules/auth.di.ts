import type {
  DependencyContainer,
} from "tsyringe";

import {
  instanceCachingFactory,
} from "tsyringe";

import { DI_TOKENS } from "../tokens.js";
import type { ITransactionManager } from "../../shared/interfaces/transaction-manager.interface.js";

// Domain interfaces

import type {
  IUserRepository,
} from "../../modules/auth/domain/repositories/user.repository.interface.js";

import type {
  ISessionRepository,
} from "../../modules/auth/domain/repositories/session.repository.interface.js";

import type {
  IPasswordService,
} from "../../modules/auth/domain/services/password.service.interface.js";

import type {
  ITokenService,
} from "../../modules/auth/domain/services/token.service.interface.js";

// Infrastructure repositories

import {
  UserRepository,
} from "../../modules/auth/infrastructure/repositories/user.repository.js";

import {
  SessionRepository,
} from "../../modules/auth/infrastructure/repositories/session.repository.js";

// Infrastructure services

import {
  BcryptPasswordService,
} from "../../modules/auth/infrastructure/services/bcrypt-password.service.js";

import {
  JwtTokenService,
} from "../../modules/auth/infrastructure/services/jwt-token.service.js";

// Application use cases

import {
  RegisterAccountUseCase,
} from "../../modules/auth/application/use-cases/register-account.use-case.js";

import {
  RegisterStaffUseCase,
} from "../../modules/auth/application/use-cases/register-staff.use-case.js";

import {
  RegisterStudentUseCase,
} from "../../modules/auth/application/use-cases/register-student.use-case.js";

import {
  LoginUseCase,
} from "../../modules/auth/application/use-cases/login.use-case.js";

import {
  LogoutUseCase,
} from "../../modules/auth/application/use-cases/logout.use-case.js";

import {
  RefreshTokenUseCase,
} from "../../modules/auth/application/use-cases/refresh-token.use-case.js";

import {
  GetCurrentUserUseCase,
} from "../../modules/auth/application/use-cases/get-current-user.use-case.js";

import {
  ChangePasswordUseCase,
} from "../../modules/auth/application/use-cases/change-password.use-case.js";

export const registerAuthDependencies = (
  container: DependencyContainer
): void => {

  const TOKENS = DI_TOKENS.AUTH;

  // ============================
  // Repositories
  // ============================

  container.register<IUserRepository>(
    TOKENS.USER_REPOSITORY,
    {
      useFactory: instanceCachingFactory(
        () => new UserRepository()
      ),
    }
  );

  container.register<ISessionRepository>(
    TOKENS.SESSION_REPOSITORY,
    {
      useFactory: instanceCachingFactory(
        () => new SessionRepository()
      ),
    }
  );

  // ============================
  // Services
  // ============================

  container.register<IPasswordService>(
    TOKENS.PASSWORD_SERVICE,
    {
      useFactory: instanceCachingFactory(
        () => new BcryptPasswordService()
      ),
    }
  );

  container.register<ITokenService>(
    TOKENS.TOKEN_SERVICE,
    {
      useFactory: instanceCachingFactory(
        () => new JwtTokenService()
      ),
    }
  );

  // ============================
  // Registration Use Cases
  // ============================

  container.register<RegisterAccountUseCase>(
    TOKENS.REGISTER_ACCOUNT_USE_CASE,
    {
      useFactory: (c) =>
        new RegisterAccountUseCase(
          c.resolve<IUserRepository>(
            TOKENS.USER_REPOSITORY
          ),
          c.resolve<IPasswordService>(
            TOKENS.PASSWORD_SERVICE
          )
        ),
    }
  );

  container.register<RegisterStaffUseCase>(
    TOKENS.REGISTER_STAFF_USE_CASE,
    {
      useFactory: (c) =>
        new RegisterStaffUseCase(
          c.resolve<RegisterAccountUseCase>(
            TOKENS.REGISTER_ACCOUNT_USE_CASE
          )
        ),
    }
  );

  container.register<RegisterStudentUseCase>(
    TOKENS.REGISTER_STUDENT_USE_CASE,
    {
      useFactory: (c) =>
        new RegisterStudentUseCase(
          c.resolve<RegisterAccountUseCase>(
            TOKENS.REGISTER_ACCOUNT_USE_CASE
          )
        ),
    }
  );

  // ============================
  // Login Use Case
  // ============================

  container.register<LoginUseCase>(
    TOKENS.LOGIN_USE_CASE,
    {
      useFactory: (c) =>
        new LoginUseCase(
          c.resolve<IUserRepository>(
            TOKENS.USER_REPOSITORY
          ),
          c.resolve<ISessionRepository>(
            TOKENS.SESSION_REPOSITORY
          ),
          c.resolve<IPasswordService>(
            TOKENS.PASSWORD_SERVICE
          ),
          c.resolve<ITokenService>(
            TOKENS.TOKEN_SERVICE
          ),
          c.resolve<ITransactionManager>(DI_TOKENS.TRANSACTION_MANAGER)
        ),
    }
  );

  // ============================
  // Logout Use Case
  // ============================

  container.register<LogoutUseCase>(
    TOKENS.LOGOUT_USE_CASE,
    {
      useFactory: (c) =>
        new LogoutUseCase(
          c.resolve<ISessionRepository>(
            TOKENS.SESSION_REPOSITORY
          ),
          c.resolve<ITokenService>(
            TOKENS.TOKEN_SERVICE
          ),
          c.resolve<IUserRepository>(
            TOKENS.USER_REPOSITORY
          ),
        ),
    }
  );

  // ============================
  // Refresh Token Use Case
  // ============================

  container.register<RefreshTokenUseCase>(
    TOKENS.REFRESH_TOKEN_USE_CASE,
    {
      useFactory: (c) =>
        new RefreshTokenUseCase(
          c.resolve<IUserRepository>(
            TOKENS.USER_REPOSITORY
          ),
          c.resolve<ISessionRepository>(
            TOKENS.SESSION_REPOSITORY
          ),
          c.resolve<ITokenService>(
            TOKENS.TOKEN_SERVICE
          )
        ),
    }
  );

  // ============================
  // Get Current User Use Case
  // ============================

  container.register<GetCurrentUserUseCase>(
    TOKENS.GET_CURRENT_USER_USE_CASE,
    {
      useFactory: (c) =>
        new GetCurrentUserUseCase(
          c.resolve<IUserRepository>(
            TOKENS.USER_REPOSITORY
          )
        ),
    }
  );

  // ============================
  // Change Password Use Case
  // ============================

  container.register<ChangePasswordUseCase>(
    TOKENS.CHANGE_PASSWORD_USE_CASE,
    {
      useFactory: (c) =>
        new ChangePasswordUseCase(
          c.resolve<IUserRepository>(
            TOKENS.USER_REPOSITORY
          ),
          c.resolve<ISessionRepository>(
            TOKENS.SESSION_REPOSITORY
          ),
          c.resolve<IPasswordService>(
            TOKENS.PASSWORD_SERVICE
          ),
          c.resolve<ITransactionManager>(DI_TOKENS.TRANSACTION_MANAGER)
        ),
    }
  );
};
