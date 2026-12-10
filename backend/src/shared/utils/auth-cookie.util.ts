import type {
    Response,
    CookieOptions,
} from "express";

import {
    COOKIE_CONFIG,
} from "../../config/cookie.config.js";

import {
    CookieName,
} from "../constants/enums/index.js";

interface IAuthCookies {
    accessToken: string;

    refreshToken: string;
}

const getClearCookieOptions = (
    options: CookieOptions
): CookieOptions => {
    const {
        maxAge,
        expires,
        ...clearOptions
    } = options;

    return clearOptions;
};

export const setAuthCookies = (
    res: Response,
    tokens: IAuthCookies
): void => {

    res.cookie(
        CookieName.ACCESS_TOKEN,
        tokens.accessToken,
        COOKIE_CONFIG.ACCESS_TOKEN
    );

    res.cookie(
        CookieName.REFRESH_TOKEN,
        tokens.refreshToken,
        COOKIE_CONFIG.REFRESH_TOKEN
    );
};

export const clearAuthCookies = (
    res: Response
): void => {

    res.clearCookie(
        CookieName.ACCESS_TOKEN,
        getClearCookieOptions(
            COOKIE_CONFIG.ACCESS_TOKEN
        )
    );

    res.clearCookie(
        CookieName.REFRESH_TOKEN,
        getClearCookieOptions(
            COOKIE_CONFIG.REFRESH_TOKEN
        )
    );
};