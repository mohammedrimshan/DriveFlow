import type { Response } from "express";

import { COOKIE_CONFIG } from "../../../../config/cookie.config.js";
import { CookieName } from "../../../../shared/constants/enums/index.js";

export function setRegistrationCookie(res: Response, credential: string, expiresAt: Date): void {
  res.cookie(CookieName.REGISTRATION_DRAFT, credential, {
    ...COOKIE_CONFIG.REGISTRATION_DRAFT,
    maxAge: Math.max(0, expiresAt.getTime() - Date.now()),
  });
}

export function clearRegistrationCookie(res: Response): void {
  res.clearCookie(CookieName.REGISTRATION_DRAFT, COOKIE_CONFIG.REGISTRATION_DRAFT);
}
