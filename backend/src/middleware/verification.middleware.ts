import type {
    RequestHandler,
} from "express";

import {
    VerificationStatus,
    ErrorMessage,
    ErrorCode,
    HttpStatusCode,
} from "../shared/constants/enums/index.js";

import {
    AppError,
    UnauthorizedError,
} from "../shared/errors/index.js";

export const verificationMiddleware: RequestHandler = (
    req,
    _res,
    next
): void => {

    if (!req.auth) {
        next(
            new UnauthorizedError(
                ErrorMessage.UNAUTHORIZED
            )
        );

        return;
    }

    if (
        req.auth.verificationStatus ===
        VerificationStatus.INCOMPLETE
    ) {
        next(
            new AppError(
                ErrorMessage.PROFILE_INCOMPLETE,
                HttpStatusCode.FORBIDDEN,
                ErrorCode.PROFILE_INCOMPLETE
            )
        );

        return;
    }

    if (
        req.auth.verificationStatus !==
        VerificationStatus.APPROVED
    ) {
        next(
            new AppError(
                ErrorMessage.PROFILE_NOT_APPROVED,
                HttpStatusCode.FORBIDDEN,
                ErrorCode.PROFILE_NOT_APPROVED
            )
        );

        return;
    }

    next();
};