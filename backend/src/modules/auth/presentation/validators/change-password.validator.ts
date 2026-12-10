import { z } from "zod";

import {
    ErrorMessage,
} from "../../../../shared/constants/enums/index.js";

import {
    PASSWORD_CONFIG,
} from "../../../../config/password.config.js";

import {
    passwordValidator,
} from "../../../../shared/validators/password.validator.js";

export const changePasswordSchema = z
    .strictObject(
        {
            currentPassword: z
                .string({
                    error: (issue) =>
                        issue.input === undefined
                            ? ErrorMessage.CURRENT_PASSWORD_REQUIRED
                            : ErrorMessage.INVALID_FIELD_TYPE,
                })
                .min(
                    1,
                    ErrorMessage.CURRENT_PASSWORD_REQUIRED
                )
                .refine(
                    (password) =>
                        Buffer.byteLength(password, "utf8") <=
                        PASSWORD_CONFIG.MAX_BYTES,
                    {
                        message: ErrorMessage.PASSWORD_TOO_LONG,
                    }
                ),

            newPassword: passwordValidator,
        },
        {
            error: ErrorMessage.UNEXPECTED_FIELDS,
        }
    )
    .refine(
        (data) =>
            data.currentPassword !== data.newPassword,
        {
            message: ErrorMessage.PASSWORD_REUSE_NOT_ALLOWED,
            path: ["newPassword"],
        }
    );