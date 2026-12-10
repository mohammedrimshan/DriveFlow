import type {
    RequestHandler,
} from "express";

import {
    CSRF_CONFIG,
} from "../config/csrf.config.js";

import {
    ErrorMessage,
    ErrorCode,
    HttpStatusCode,
} from "../shared/constants/enums/index.js";

import {
    AppError,
} from "../shared/errors/index.js";

const safeMethods = new Set<string>(
    CSRF_CONFIG.SAFE_METHODS
);

const allowedOrigins = new Set<string>(
    CSRF_CONFIG.ALLOWED_ORIGINS
);

export const csrfMiddleware: RequestHandler = (
    req,
    _res,
    next
): void => {

    // 1. Skip safe HTTP methods

    if (safeMethods.has(req.method.toUpperCase())) {
        next();

        return;
    }

    // 2. Retrieve request origin

    const origin = req.get("Origin");

    // 3. Reject requests without an origin

    if (!origin) {
        next(
            new AppError(
                ErrorMessage.CSRF_ORIGIN_REQUIRED,
                HttpStatusCode.FORBIDDEN,
                ErrorCode.CSRF_VALIDATION_FAILED
            )
        );

        return;
    }

    // 4. Validate the request origin

    if (!allowedOrigins.has(origin)) {
        next(
            new AppError(
                ErrorMessage.CSRF_ORIGIN_NOT_ALLOWED,
                HttpStatusCode.FORBIDDEN,
                ErrorCode.CSRF_VALIDATION_FAILED
            )
        );

        return;
    }

    // 5. Allow trusted requests

    next();
};