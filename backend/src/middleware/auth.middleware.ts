import type {
    RequestHandler,
} from "express";

import {
    AccountStatus,
    CookieName,
    ErrorMessage,
    ErrorCode,
    HttpStatusCode,
} from "../shared/constants/enums/index.js";

import {
    AppError,
    UnauthorizedError,
} from "../shared/errors/index.js";

import { diContainer } from "../di/container.js";

import { DI_TOKENS } from "../di/tokens.js";

import type {
    IUserRepository,
} from "../modules/auth/domain/repositories/user.repository.interface.js";

import type {
    ISessionRepository,
} from "../modules/auth/domain/repositories/session.repository.interface.js";

import type {
    ITokenService,
} from "../modules/auth/domain/services/token.service.interface.js";
import { matchesSecurityVersion } from "../modules/auth/domain/services/security-version.js";

export const authMiddleware: RequestHandler = async (
    req,
    _res,
    next
): Promise<void> => {
    try {

        // 1. Extract access token from cookies

        const accessToken =
            req.cookies?.[CookieName.ACCESS_TOKEN];

        if (
            typeof accessToken !== "string" ||
            !accessToken
        ) {
            throw new UnauthorizedError(
                ErrorMessage.ACCESS_TOKEN_REQUIRED
            );
        }

        // 2. Resolve dependencies

        const tokenService =
            diContainer.resolve<ITokenService>(
                DI_TOKENS.AUTH.TOKEN_SERVICE
            );

        const sessionRepository =
            diContainer.resolve<ISessionRepository>(
                DI_TOKENS.AUTH.SESSION_REPOSITORY
            );

        const userRepository =
            diContainer.resolve<IUserRepository>(
                DI_TOKENS.AUTH.USER_REPOSITORY
            );

        // 3. Verify access token

        const payload =
            tokenService.verifyAccessToken(accessToken);

        // 4. Retrieve session

        const session =
            await sessionRepository.findById(
                payload.sessionId
            );

        if (!session) {
            throw new AppError(
                ErrorMessage.SESSION_NOT_FOUND,
                HttpStatusCode.UNAUTHORIZED,
                ErrorCode.SESSION_NOT_FOUND
            );
        }

        // 5. Validate session ownership

        if (session.userId !== payload.userId) {
            throw new AppError(
                ErrorMessage.INVALID_ACCESS_TOKEN,
                HttpStatusCode.UNAUTHORIZED,
                ErrorCode.INVALID_ACCESS_TOKEN
            );
        }

        // 6. Check session revocation

        if (session.revokedAt) {
            throw new AppError(
                ErrorMessage.SESSION_REVOKED,
                HttpStatusCode.UNAUTHORIZED,
                ErrorCode.SESSION_REVOKED
            );
        }

        // 7. Check session expiry

        if (
            session.expiresAt.getTime() <= Date.now()
        ) {
            throw new AppError(
                ErrorMessage.SESSION_EXPIRED,
                HttpStatusCode.UNAUTHORIZED,
                ErrorCode.SESSION_EXPIRED
            );
        }

        // 8. Retrieve current user

        const user =
            await userRepository.findById(
                payload.userId
            );

        if (!user) {
            throw new UnauthorizedError(
                ErrorMessage.USER_NOT_FOUND
            );
        }

        // 9. Validate account status

        if (
            user.accountStatus === AccountStatus.BLOCKED
        ) {
            throw new AppError(
                ErrorMessage.ACCOUNT_BLOCKED,
                HttpStatusCode.FORBIDDEN,
                ErrorCode.ACCOUNT_BLOCKED
            );
        }

        if (!matchesSecurityVersion(session.securityVersion, user.securityVersion)) {
            throw new AppError(
                ErrorMessage.SESSION_REVOKED, HttpStatusCode.UNAUTHORIZED, ErrorCode.SESSION_REVOKED,
            );
        }

        // 10. Attach authentication context

        req.auth = {
            userId: user.id,

            sessionId: session.id,

            securityVersion: session.securityVersion,

            role: user.role,

            accountStatus: user.accountStatus,

            verificationStatus:
                user.verificationStatus,

            isEmailVerified:
                user.isEmailVerified,

            isPhoneVerified:
                user.isPhoneVerified,
        };

        next();

    } catch (error) {
        next(error);
    }
};
