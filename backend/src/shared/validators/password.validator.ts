import { z } from "zod";

import {
    PASSWORD_CONFIG,
} from "../../config/password.config.js";

import {
    ErrorMessage,
} from "../constants/enums/index.js";

export const passwordValidator = z
    .string({
        error: (issue) =>
            issue.input === undefined
                ? ErrorMessage.PASSWORD_REQUIRED
                : ErrorMessage.INVALID_FIELD_TYPE,
    })
    .min(
        PASSWORD_CONFIG.MIN_LENGTH,
        ErrorMessage.PASSWORD_TOO_SHORT
    )
    .refine(
        (password) =>
            Buffer.byteLength(password, "utf8") <=
            PASSWORD_CONFIG.MAX_BYTES,
        {
            message: ErrorMessage.PASSWORD_TOO_LONG,
        }
    );