import { z } from "zod";

import { TURNSTILE_CONFIG } from "../../../../config/turnstile.config.js";
import { ErrorMessage } from "../../../../shared/constants/enums/index.js";
import { normalizeIndianMobile } from "../../../../shared/validators/indian-mobile.validator.js";
import { passwordValidator } from "../../../../shared/validators/password.validator.js";
import { isOtpId } from "../../../otp/application/services/otp-authorization.js";
import {
  addressSchema, personalDetailsSchema, presentAddressSchema, vehicleClassIdsSchema,
} from "../../application/services/self-registration-validation.js";

const revision = z.number().int().positive();
const challengeId = z.string().refine(isOtpId, ErrorMessage.INVALID_REQUEST);
const proof = z.strictObject({ challengeId, otp: z.string().regex(/^[0-9]{6}$/).length(6).optional() });

export const createDraftSchema = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  phone: z.string().transform((value) => normalizeIndianMobile(value)).pipe(z.string()),
});
export const sendContactsSchema = z.strictObject({ revision });
export const resendContactSchema = z.strictObject({ challengeId, revision });
export const verifyContactsSchema = z.strictObject({ revision, email: proof, sms: proof });
export const personalDetailsStepSchema = z.strictObject({ revision, personalDetails: personalDetailsSchema });
export const addressesStepSchema = z.strictObject({
  revision,
  presentAddress: presentAddressSchema,
  permanent: z.discriminatedUnion("sameAsPresentAddress", [
    z.strictObject({ sameAsPresentAddress: z.literal(true) }),
    z.strictObject({ sameAsPresentAddress: z.literal(false), address: addressSchema }),
  ]),
});
export const vehicleClassesStepSchema = z.strictObject({ revision, selectedVehicleClassIds: vehicleClassIdsSchema });
export const activateDraftSchema = z.strictObject({
  revision,
  password: passwordValidator,
  passwordConfirmation: passwordValidator,
  captchaToken: z.string().min(1).max(TURNSTILE_CONFIG.MAX_TOKEN_LENGTH)
    .refine((value) => !/[\s\x00-\x1f\x7f]/.test(value), ErrorMessage.REGISTRATION_CAPTCHA_INVALID),
});
