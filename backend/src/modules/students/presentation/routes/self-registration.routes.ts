import { Router, type RequestHandler } from "express";
import { z } from "zod";

import { csrfMiddleware } from "../../../../middleware/csrf.middleware.js";
import {
  otpGenerationRateLimiter, otpVerificationRateLimiter,
} from "../../../../middleware/rate-limit.middleware.js";
import { validateRequest } from "../../../../middleware/request-validation.middleware.js";
import { RegistrationDraftSessionScope } from "../../../../shared/constants/enums/index.js";
import type { SelfRegistrationAccessService } from "../../application/services/self-registration-access.js";
import { SelfRegistrationController, type ISelfRegistrationUseCases } from "../controllers/self-registration.controller.js";
import { requireRegistrationDraft } from "../middleware/registration-draft.middleware.js";
import {
  activateDraftSchema, addressesStepSchema, createDraftSchema, personalDetailsStepSchema,
  resendContactSchema, sendContactsSchema, vehicleClassesStepSchema, verifyContactsSchema,
} from "../validators/self-registration.validator.js";

const noStore: RequestHandler = (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
};

const emptyQuery = z.strictObject({});
const validateBody = (body: z.ZodType) => validateRequest({ body, query: emptyQuery });

// Mount at the API prefix. The parent application supplies the general API limiter,
// body parsing, cookie parsing and centralized error handler.
export function createSelfRegistrationRouter(
  useCases: ISelfRegistrationUseCases,
  access: Pick<SelfRegistrationAccessService, "load">,
): Router {
  const router = Router();
  const controller = new SelfRegistrationController(useCases);
  const restricted = requireRegistrationDraft(access);
  const contactOnly = requireRegistrationDraft(access, RegistrationDraftSessionScope.SELF_REGISTRATION);
  const verified = requireRegistrationDraft(access, RegistrationDraftSessionScope.CONTACT_VERIFIED_REGISTRATION);
  const current = "/students/drafts/current";

  router.post("/students/drafts", noStore, csrfMiddleware, validateBody(createDraftSchema), controller.create);
  router.get(current, noStore, restricted, validateRequest({ query: emptyQuery }), controller.get);
  router.post(`${current}/contacts/send`, noStore, csrfMiddleware, otpGenerationRateLimiter,
    contactOnly, validateBody(sendContactsSchema), controller.send);
  router.post("/otp/resend", noStore, csrfMiddleware, otpGenerationRateLimiter,
    contactOnly, validateBody(resendContactSchema), controller.resend);
  router.post(`${current}/contacts/verify`, noStore, csrfMiddleware, otpVerificationRateLimiter,
    contactOnly, validateBody(verifyContactsSchema), controller.verify);
  router.put(`${current}/personal-details`, noStore, csrfMiddleware, verified,
    validateBody(personalDetailsStepSchema), controller.savePersonalDetails);
  router.put(`${current}/addresses`, noStore, csrfMiddleware, verified,
    validateBody(addressesStepSchema), controller.saveAddresses);
  router.put(`${current}/vehicle-classes`, noStore, csrfMiddleware, verified,
    validateBody(vehicleClassesStepSchema), controller.saveVehicleClasses);
  router.post(`${current}/activate`, noStore, csrfMiddleware, verified,
    validateBody(activateDraftSchema), controller.activate);
  return router;
}
