import type { CookieOptions } from "express";

import { env } from "./env.config.js";
import { JWT_CONFIG } from "./jwt.config.js";

const baseCookieOptions: CookieOptions = {
    httpOnly: true,

    secure: env.NODE_ENV === "production",

    sameSite: "lax",
};

export const COOKIE_CONFIG = {
    REGISTRATION_DRAFT: {
        ...baseCookieOptions,
        path: env.API_PREFIX,
    },

    ACCESS_TOKEN: {
        ...baseCookieOptions,

        path: env.API_PREFIX,

        maxAge:
            JWT_CONFIG.ACCESS_TOKEN.EXPIRES_IN * 1000,
    },

    REFRESH_TOKEN: {
        ...baseCookieOptions,

        path: `${env.API_PREFIX}/auth`,

        maxAge:
            JWT_CONFIG.REFRESH_TOKEN.EXPIRES_IN * 1000,
    },
} satisfies Record<string, CookieOptions>;
