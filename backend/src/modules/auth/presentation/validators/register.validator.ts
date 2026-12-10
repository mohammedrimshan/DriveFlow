import { z } from "zod";

import {
    ErrorMessage,
} from "../../../../shared/constants/enums/index.js";

import {
    passwordValidator,
} from "../../../../shared/validators/password.validator.js";

export const registerSchema = z.strictObject(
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

        password: passwordValidator,
    },
    {
        error: ErrorMessage.UNEXPECTED_FIELDS,
    }
);