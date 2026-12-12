import { z } from "zod";

import {
    ErrorMessage,
} from "../../../../shared/constants/enums/index.js";

import {
    PASSWORD_CONFIG,
} from "../../../../config/password.config.js";
import { normalizeIndianMobile } from "../../../../shared/validators/indian-mobile.validator.js";
import type { ILoginDTO } from "../../application/dto/login.dto.js";

const emailSchema = z.email();

export const loginSchema = z.strictObject(
    {
        email: z.string({ error: ErrorMessage.INVALID_CREDENTIALS }).optional(),
        phone: z.string({ error: ErrorMessage.INVALID_CREDENTIALS }).optional(),

        password: z
            .string({
                error: (issue) =>
                    issue.input === undefined
                        ? ErrorMessage.PASSWORD_REQUIRED
                        : ErrorMessage.INVALID_FIELD_TYPE,
            })
            .min(
                1,
                ErrorMessage.PASSWORD_REQUIRED
            )
            .refine(
                (password) =>
                    Buffer.byteLength(password, "utf8") <=
                    PASSWORD_CONFIG.MAX_BYTES,
                {
                    message: ErrorMessage.PASSWORD_TOO_LONG,
                }
            ),
    },
    {
        error: ErrorMessage.UNEXPECTED_FIELDS,
    }
).transform((data, ctx): ILoginDTO => {
    if (data.email !== undefined && data.phone === undefined) {
        const email = data.email.trim().toLowerCase();
        if (emailSchema.safeParse(email).success) return { email, password: data.password };
    }
    if (data.phone !== undefined && data.email === undefined) {
        const phone = normalizeIndianMobile(data.phone);
        if (phone !== null) return { phone, password: data.password };
    }

    ctx.addIssue({ code: "custom", message: ErrorMessage.INVALID_CREDENTIALS });
    return z.NEVER;
});
