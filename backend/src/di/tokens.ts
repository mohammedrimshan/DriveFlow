export const DI_TOKENS = {
  AUTH: {
    USER_REPOSITORY: Symbol("UserRepository"),

    SESSION_REPOSITORY: Symbol("SessionRepository"),

    PASSWORD_SERVICE: Symbol("PasswordService"),

    TOKEN_SERVICE: Symbol("TokenService"),

    REGISTER_ACCOUNT_USE_CASE: Symbol("RegisterAccountUseCase"),

    REGISTER_STAFF_USE_CASE: Symbol("RegisterStaffUseCase"),

    REGISTER_STUDENT_USE_CASE: Symbol("RegisterStudentUseCase"),

    LOGIN_USE_CASE: Symbol("LoginUseCase"),

    LOGOUT_USE_CASE: Symbol("LogoutUseCase"),

    REFRESH_TOKEN_USE_CASE: Symbol("RefreshTokenUseCase"),

    GET_CURRENT_USER_USE_CASE: Symbol("GetCurrentUserUseCase"),

    CHANGE_PASSWORD_USE_CASE: Symbol("ChangePasswordUseCase"),
  },
} as const;