import type { Request, RequestHandler } from "express";

import { authMiddleware } from "../../../../middleware/auth.middleware.js";
import { CookieName, RegistrationDraftSessionScope, UserRole, VerificationStatus } from "../../../../shared/constants/enums/index.js";
import { ForbiddenError, UnauthorizedError } from "../../../../shared/errors/index.js";
import type { SelfRegistrationAccessService } from "../../application/services/self-registration-access.js";

interface IRegistrationContext {
  credential: string;
  draftId: string;
  scope: RegistrationDraftSessionScope;
}

declare global {
  namespace Express {
    interface Request {
      registration?: IRegistrationContext;
    }
  }
}

export function requireRegistrationContext(req: Request): IRegistrationContext {
  if (!req.registration) throw new UnauthorizedError();
  return req.registration;
}

export function requireRegistrationDraft(
  access: Pick<SelfRegistrationAccessService, "load">,
  scope?: RegistrationDraftSessionScope,
): RequestHandler {
  return async (req, _res, next) => {
    const credential: unknown = req.cookies?.[CookieName.REGISTRATION_DRAFT];
    if (typeof credential !== "string" || !credential) throw new UnauthorizedError();
    const { draft, session } = await access.load(credential);
    if (scope !== undefined && session.scope !== scope) throw new ForbiddenError();
    req.registration = { credential, draftId: draft.id, scope: session.scope };
    next();
  };
}

// Supply this handler only to the registration dropdown and postal GET routes.
import { env } from "../../../../config/env.config.js";

export function allowRegistrationMasterData(
  access: Pick<SelfRegistrationAccessService, "load">,
): RequestHandler {
  const requireVerified = requireRegistrationDraft(access, RegistrationDraftSessionScope.CONTACT_VERIFIED_REGISTRATION);
  return (req, res, next) => {
    if (req.cookies?.[CookieName.ACCESS_TOKEN] !== undefined || req.cookies?.[CookieName.REGISTRATION_DRAFT] === undefined) {
      return authMiddleware(req, res, (error?: unknown) => {
        if (error) return next(error);
        if (req.auth?.role === UserRole.STUDENT && (req.auth.verificationStatus === VerificationStatus.PENDING || (env.ADMISSION_PAYMENTS_ENABLED && req.auth.verificationStatus !== VerificationStatus.APPROVED))) return next(new ForbiddenError());
        next();
      });
    }
    return requireVerified(req, res, next);
  };
}
