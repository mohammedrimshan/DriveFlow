import type {
    Request,
    Response,
} from "express";

import {
    diContainer,
} from "../../../../di/container.js";

import {
    DI_TOKENS,
} from "../../../../di/tokens.js";

import {
    CookieName,
    ErrorMessage,
    HttpStatusCode,
    SuccessMessage,
} from "../../../../shared/constants/enums/index.js";

import {
    UnauthorizedError,
} from "../../../../shared/errors/index.js";

import {
    sendSuccessResponse,
} from "../../../../shared/responses/index.js";

import {
    setAuthCookies,
    clearAuthCookies,
} from "../../../../shared/utils/auth-cookie.util.js";

import type {
    IRegisterDTO,
} from "../../application/dto/register.dto.js";

import type {
    ILoginDTO,
} from "../../application/dto/login.dto.js";

import type {
    IChangePasswordDTO,
} from "../../application/dto/change-password.dto.js";

import type {
    RegisterStaffUseCase,
} from "../../application/use-cases/register-staff.use-case.js";

import type {
    RegisterStudentUseCase,
} from "../../application/use-cases/register-student.use-case.js";

import type {
    LoginUseCase,
} from "../../application/use-cases/login.use-case.js";

import type {
    RefreshTokenUseCase,
} from "../../application/use-cases/refresh-token.use-case.js";

import type {
    LogoutUseCase,
} from "../../application/use-cases/logout.use-case.js";

import type {
    GetCurrentUserUseCase,
} from "../../application/use-cases/get-current-user.use-case.js";

import type {
    ChangePasswordUseCase,
} from "../../application/use-cases/change-password.use-case.js";

export class AuthController {

    private readonly tokens = DI_TOKENS.AUTH;

    // Register staff

    registerStaff = async (
        _req: Request,
        res: Response
    ): Promise<void> => {

        res.setHeader("Cache-Control", "no-store");

        const data =
            res.locals.validatedData.body as IRegisterDTO;

        const useCase =
            diContainer.resolve<RegisterStaffUseCase>(
                this.tokens.REGISTER_STAFF_USE_CASE
            );

        const user = await useCase.execute(data);

        sendSuccessResponse(
            res,
            HttpStatusCode.CREATED,
            SuccessMessage.REGISTRATION_SUCCESS,
            user
        );
    };

    // Register student

    registerStudent = async (
        _req: Request,
        res: Response
    ): Promise<void> => {

        res.setHeader("Cache-Control", "no-store");

        const data =
            res.locals.validatedData.body as IRegisterDTO;

        const useCase =
            diContainer.resolve<RegisterStudentUseCase>(
                this.tokens.REGISTER_STUDENT_USE_CASE
            );

        const user = await useCase.execute(data);

        sendSuccessResponse(
            res,
            HttpStatusCode.CREATED,
            SuccessMessage.REGISTRATION_SUCCESS,
            user
        );
    };

    // Login

    login = async (
        _req: Request,
        res: Response
    ): Promise<void> => {

        res.setHeader("Cache-Control", "no-store");

        const data =
            res.locals.validatedData.body as ILoginDTO;

        const useCase =
            diContainer.resolve<LoginUseCase>(
                this.tokens.LOGIN_USE_CASE
            );

        const result = await useCase.execute(data);

        setAuthCookies(res, result.tokens);

        sendSuccessResponse(
            res,
            HttpStatusCode.OK,
            SuccessMessage.LOGIN_SUCCESS,
            result.user
        );
    };

    // Refresh token

    refreshToken = async (
        req: Request,
        res: Response
    ): Promise<void> => {

        res.setHeader("Cache-Control", "no-store");

        const refreshToken =
            req.cookies?.[CookieName.REFRESH_TOKEN];

        if (
            typeof refreshToken !== "string" ||
            !refreshToken
        ) {
            throw new UnauthorizedError(
                ErrorMessage.REFRESH_TOKEN_REQUIRED
            );
        }

        const useCase =
            diContainer.resolve<RefreshTokenUseCase>(
                this.tokens.REFRESH_TOKEN_USE_CASE
            );

        const result =
            await useCase.execute(refreshToken);

        setAuthCookies(res, result.tokens);

        sendSuccessResponse(
            res,
            HttpStatusCode.OK,
            SuccessMessage.TOKEN_REFRESHED,
            result.user
        );
    };

    // Logout

    logout = async (
        req: Request,
        res: Response
    ): Promise<void> => {

        res.setHeader("Cache-Control", "no-store");

        const cookie =
            req.cookies?.[CookieName.REFRESH_TOKEN];

        const refreshToken =
            typeof cookie === "string"
                ? cookie
                : undefined;

        const useCase =
            diContainer.resolve<LogoutUseCase>(
                this.tokens.LOGOUT_USE_CASE
            );

        await useCase.execute(refreshToken);

        clearAuthCookies(res);

        sendSuccessResponse(
            res,
            HttpStatusCode.OK,
            SuccessMessage.LOGOUT_SUCCESS
        );
    };

    // Get current authenticated user

    getCurrentUser = async (
        req: Request,
        res: Response
    ): Promise<void> => {

        res.setHeader("Cache-Control", "no-store");

        if (!req.auth) {
            throw new UnauthorizedError(
                ErrorMessage.UNAUTHORIZED
            );
        }

        const useCase =
            diContainer.resolve<GetCurrentUserUseCase>(
                this.tokens.GET_CURRENT_USER_USE_CASE
            );

        const user = await useCase.execute(
            req.auth.userId
        );

        sendSuccessResponse(
            res,
            HttpStatusCode.OK,
            SuccessMessage.PROFILE_FETCHED,
            user
        );
    };

    // Change password

    changePassword = async (
        req: Request,
        res: Response
    ): Promise<void> => {

        res.setHeader("Cache-Control", "no-store");

        if (!req.auth) {
            throw new UnauthorizedError(
                ErrorMessage.UNAUTHORIZED
            );
        }

        const data =
            res.locals.validatedData.body as IChangePasswordDTO;

        const useCase =
            diContainer.resolve<ChangePasswordUseCase>(
                this.tokens.CHANGE_PASSWORD_USE_CASE
            );

        await useCase.execute(
            req.auth.userId,
            data,
            req.auth.securityVersion
        );

        clearAuthCookies(res);

        sendSuccessResponse(
            res,
            HttpStatusCode.OK,
            SuccessMessage.PASSWORD_CHANGED
        );
    };
}
