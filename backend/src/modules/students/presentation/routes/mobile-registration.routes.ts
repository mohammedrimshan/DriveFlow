import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { CookieName, HttpStatusCode, SuccessMessage, RegistrationDraftSessionScope, ErrorMessage } from "../../../../shared/constants/enums/index.js";
import { UnauthorizedError } from "../../../../shared/errors/index.js";
import { validateRequest } from "../../../../middleware/request-validation.middleware.js";
import { csrfMiddleware } from "../../../../middleware/csrf.middleware.js";
import { otpGenerationRateLimiter, otpVerificationRateLimiter } from "../../../../middleware/rate-limit.middleware.js";
import { sendSuccessResponse } from "../../../../shared/responses/index.js";
import { normalizeTrustedOtpIp } from "../../../otp/application/services/otp-authorization.js";
import type { MobileRegistrationService } from "../../application/services/mobile-registration.service.js";
import { activateDraftSchema, addressesStepSchema, personalDetailsStepSchema } from "../validators/self-registration.validator.js";
import { setRegistrationCookie, clearRegistrationCookie } from "../utils/registration-cookie.util.js";

import { startMobileRegistrationSchema, restartMobileRegistrationSchema, issueMobileOtpSchema, resendMobileOtpSchema, verifyMobileOtpSchema, selectRegistrationCourseSchema, registrationCourseQuerySchema, emptyRegistrationQuerySchema } from "../validators/mobile-registration.validator.js";

const validateBody = (body: z.ZodType) => validateRequest({ body, query: emptyRegistrationQuerySchema });

function credential(req: Request): string {
  const value: unknown = req.cookies?.[CookieName.REGISTRATION_DRAFT];
  if (typeof value !== "string" || !value) throw new UnauthorizedError();
  return value;
}
function ip(req: Request) {
  const value = normalizeTrustedOtpIp(req.ip ?? req.socket.remoteAddress);
  if (!value) throw new UnauthorizedError(ErrorMessage.INVALID_REQUEST);
  return value;
}
function response(res: Response, data: unknown, status: HttpStatusCode = HttpStatusCode.OK, message: SuccessMessage = SuccessMessage.REGISTRATION_DRAFT_UPDATED) {
  sendSuccessResponse(res, status, message, data);
}
function cookieResponse(res: Response, result: { credential: string; draft: { expiresAt: Date } }, status: HttpStatusCode = HttpStatusCode.OK) {
  setRegistrationCookie(res, result.credential, result.draft.expiresAt);
  response(res, result.draft, status);
}

export function createMobileRegistrationRouter(service: MobileRegistrationService): Router {
  const router = Router();
  const route = "/students/mobile-registration";
  router.use(route, (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); }, csrfMiddleware);
  router.post(route, validateBody(startMobileRegistrationSchema), async (_req, res) => {
    const input = res.locals.validatedData.body as z.infer<typeof startMobileRegistrationSchema>;
    cookieResponse(res, await service.start(input.phone), HttpStatusCode.CREATED);
  });
  router.get(route, validateRequest({ query: emptyRegistrationQuerySchema }), async (req, res) => { response(res, await service.get(credential(req))); });
  router.post(route + "/otp/issue", otpGenerationRateLimiter, validateBody(issueMobileOtpSchema), async (req, res) => {
    response(res, await service.issue(credential(req), res.locals.validatedData.body as z.infer<typeof issueMobileOtpSchema>, ip(req)), HttpStatusCode.OK, SuccessMessage.REGISTRATION_OTP_DELIVERY);
  });
  router.post(route + "/otp/resend", otpGenerationRateLimiter, validateBody(resendMobileOtpSchema), async (req, res) => {
    response(res, await service.resend(credential(req), res.locals.validatedData.body as z.infer<typeof resendMobileOtpSchema>, ip(req)), HttpStatusCode.OK, SuccessMessage.REGISTRATION_OTP_DELIVERY);
  });
  router.post(route + "/otp/verify", otpVerificationRateLimiter, validateBody(verifyMobileOtpSchema), async (req, res) => {
    cookieResponse(res, await service.verify(credential(req), res.locals.validatedData.body as z.infer<typeof verifyMobileOtpSchema>, ip(req)));
  });
  router.post(route + "/restart", validateBody(restartMobileRegistrationSchema), async (req, res) => {
    const input = res.locals.validatedData.body as z.infer<typeof restartMobileRegistrationSchema>;
    cookieResponse(res, await service.restart(credential(req), input.revision, input.phone, ip(req)));
  });
  router.put(route + "/personal-details", validateBody(personalDetailsStepSchema), async (req, res) => {
    const body = res.locals.validatedData.body as z.infer<typeof personalDetailsStepSchema>;
    response(res, await service.save(credential(req), { ...body, step: "personalDetails" }));
  });
  router.put(route + "/addresses", validateBody(addressesStepSchema), async (req, res) => {
    const body = res.locals.validatedData.body as z.infer<typeof addressesStepSchema>;
    response(res, await service.save(credential(req), { ...body, step: "addresses" }));
  });
  router.get(route + "/courses", validateRequest({ query: registrationCourseQuerySchema }), async (req, res) => {
    const query = res.locals.validatedData.query as { page?: number; limit?: number };
    response(res, await service.listCourses(credential(req), query.page, query.limit), HttpStatusCode.OK, SuccessMessage.COURSE_PACKAGES_FETCHED);
  });
  router.put(route + "/course", validateBody(selectRegistrationCourseSchema), async (req, res) => {
    const body = res.locals.validatedData.body as z.infer<typeof selectRegistrationCourseSchema>;
    response(res, await service.select(credential(req), body.revision, body.id, body.version));
  });
  router.post(route + "/submit", validateBody(activateDraftSchema), async (req, res) => {
    const result = await service.submit(credential(req), res.locals.validatedData.body as z.infer<typeof activateDraftSchema>, ip(req));
    clearRegistrationCookie(res);
    response(res, result, HttpStatusCode.CREATED, SuccessMessage.REGISTRATION_SUCCESS);
  });
  return router;
}

export function requireVerifiedMobileRegistration(service: MobileRegistrationService) {
  return async (req: Request, res: Response, next: (error?: unknown) => void) => {
    await service.load(credential(req), RegistrationDraftSessionScope.MOBILE_VERIFIED_REGISTRATION);
    res.set("Cache-Control", "no-store");
    next();
  };
}
