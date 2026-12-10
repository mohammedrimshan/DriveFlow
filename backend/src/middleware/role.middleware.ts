import type {
    RequestHandler,
} from "express";

import {
    UserRole,
    ErrorMessage,
} from "../shared/constants/enums/index.js";

import {
    UnauthorizedError,
    ForbiddenError,
} from "../shared/errors/index.js";

export const roleMiddleware = (
    ...allowedRoles: UserRole[]
): RequestHandler => {
    return (req, _res, next): void => {

        if (!req.auth) {
            next(
                new UnauthorizedError(
                    ErrorMessage.UNAUTHORIZED
                )
            );

            return;
        }

        if (
            !allowedRoles.includes(req.auth.role)
        ) {
            next(
                new ForbiddenError(
                    ErrorMessage.FORBIDDEN
                )
            );

            return;
        }

        next();
    };
};