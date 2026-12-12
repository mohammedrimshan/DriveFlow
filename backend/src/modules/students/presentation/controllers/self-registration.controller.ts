import type { Request, RequestHandler, Response } from "express";
import type { z } from "zod";

import { ErrorMessage, HttpStatusCode, SuccessMessage } from "../../../../shared/constants/enums/index.js";
import { ValidationError } from "../../../../shared/errors/index.js";
import { sendSuccessResponse } from "../../../../shared/responses/index.js";
import type { IOtpDeliveryDTO } from "../../../otp/application/dto/otp.dto.js";
import type { SaveSelfRegistrationStepDTO } from "../../application/dto/self-registration.dto.js";
import type { ActivateSelfRegistrationUseCase } from "../../application/use-cases/activate-self-registration.use-case.js";
import type { CreateSelfRegistrationDraftUseCase } from "../../application/use-cases/create-self-registration-draft.use-case.js";
import type { GetSelfRegistrationDraftUseCase } from "../../application/use-cases/get-self-registration-draft.use-case.js";
import type { SaveSelfRegistrationStepUseCase } from "../../application/use-cases/save-self-registration-step.use-case.js";
import type { SelfRegistrationOtpUseCase } from "../../application/use-cases/self-registration-otp.use-case.js";
import { requireRegistrationContext } from "../middleware/registration-draft.middleware.js";
import { clearRegistrationCookie, setRegistrationCookie } from "../utils/registration-cookie.util.js";
import type {
  activateDraftSchema, addressesStepSchema, createDraftSchema, personalDetailsStepSchema,
  resendContactSchema, sendContactsSchema, vehicleClassesStepSchema, verifyContactsSchema,
} from "../validators/self-registration.validator.js";

export interface ISelfRegistrationUseCases {
  create: Pick<CreateSelfRegistrationDraftUseCase, "execute">;
  get: Pick<GetSelfRegistrationDraftUseCase, "execute">;
  otp: Pick<SelfRegistrationOtpUseCase, "sendContacts" | "resendContact" | "verifyContacts">;
  save: Pick<SaveSelfRegistrationStepUseCase, "execute">;
  activate: Pick<ActivateSelfRegistrationUseCase, "execute">;
}

// The route's validateRequest middleware is the sole source of request bodies for these handlers.
function validatedBody<Schema extends z.ZodType>(res: Response): z.output<Schema> {
  return res.locals.validatedData.body as z.output<Schema>;
}

function clientIp(req: Request): string {
  if (!req.ip) throw new ValidationError(ErrorMessage.INVALID_REQUEST);
  return req.ip;
}

function safeDelivery({ channel, delivery, challengeId }: Omit<IOtpDeliveryDTO, "challengeId"> & { challengeId?: string }) {
  return { channel, delivery, ...(challengeId === undefined ? {} : { challengeId }) };
}

export class SelfRegistrationController {
  constructor(private readonly useCases: ISelfRegistrationUseCases) {}

  create: RequestHandler = async (_req, res) => {
    const { credential, draft } = await this.useCases.create.execute(validatedBody<typeof createDraftSchema>(res));
    setRegistrationCookie(res, credential, draft.expiresAt);
    sendSuccessResponse(res, HttpStatusCode.CREATED, SuccessMessage.REGISTRATION_DRAFT_CREATED, draft);
  };

  get: RequestHandler = async (req, res) => {
    const draft = await this.useCases.get.execute(requireRegistrationContext(req).credential);
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.DATA_FETCHED, draft);
  };

  send: RequestHandler = async (req, res) => {
    const { revision } = validatedBody<typeof sendContactsSchema>(res);
    const result = await this.useCases.otp.sendContacts(requireRegistrationContext(req).credential, revision, clientIp(req));
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.REGISTRATION_OTP_DELIVERY, {
      email: safeDelivery(result.email),
      sms: safeDelivery(result.sms),
    });
  };

  resend: RequestHandler = async (req, res) => {
    const { revision, challengeId } = validatedBody<typeof resendContactSchema>(res);
    const result = await this.useCases.otp.resendContact(
      requireRegistrationContext(req).credential, revision, challengeId, clientIp(req),
    );
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.REGISTRATION_OTP_DELIVERY, safeDelivery(result));
  };

  verify: RequestHandler = async (req, res) => {
    const input = validatedBody<typeof verifyContactsSchema>(res);
    const result = await this.useCases.otp.verifyContacts(requireRegistrationContext(req).credential, input, clientIp(req));
    if (result.complete) {
      setRegistrationCookie(res, result.credential, result.draft.expiresAt);
      sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.REGISTRATION_CONTACT_VERIFICATION, {
        complete: true, emailVerified: true, smsVerified: true, draft: result.draft,
      });
      return;
    }
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.REGISTRATION_CONTACT_VERIFICATION, {
      complete: false, emailVerified: result.emailVerified, smsVerified: result.smsVerified,
    });
  };

  savePersonalDetails: RequestHandler = (req, res) =>
    this.saveStep(req, res, { step: "personalDetails", ...validatedBody<typeof personalDetailsStepSchema>(res) });

  saveAddresses: RequestHandler = (req, res) =>
    this.saveStep(req, res, { step: "addresses", ...validatedBody<typeof addressesStepSchema>(res) });

  saveVehicleClasses: RequestHandler = (req, res) =>
    this.saveStep(req, res, { step: "vehicleClasses", ...validatedBody<typeof vehicleClassesStepSchema>(res) });

  activate: RequestHandler = async (req, res) => {
    const result = await this.useCases.activate.execute(
      requireRegistrationContext(req).credential, validatedBody<typeof activateDraftSchema>(res), req.ip,
    );
    clearRegistrationCookie(res);
    sendSuccessResponse(res, HttpStatusCode.CREATED, SuccessMessage.REGISTRATION_SUCCESS, result);
  };

  private async saveStep(req: Request, res: Response, input: SaveSelfRegistrationStepDTO): Promise<void> {
    const draft = await this.useCases.save.execute(requireRegistrationContext(req).credential, input);
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.REGISTRATION_DRAFT_UPDATED, draft);
  }
}
