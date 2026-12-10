import { z } from "zod";

import {
    ErrorMessage,
} from "../../../../shared/constants/enums/index.js";

import {
    PASSWORD_CONFIG,
} from "../../../../config/password.config.js";

export const loginSchema = z.strictObject(
    {
        email: z
            .string({
                error: (issue) =>
                    issue.input === undefined
                        ? ErrorMessage.EMAIL_REQUIRED
                        : ErrorMessage.INVALID_FIELD_TYPE,
            })
            .trim()
            .min(1, ErrorMessage.EMAIL_REQUIRED)
            .toLowerCase()
            .pipe(
                z.email({
                    error: ErrorMessage.INVALID_EMAIL,
                })
            ),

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
);