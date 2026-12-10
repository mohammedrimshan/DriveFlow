import bcrypt from "bcrypt";

import { PASSWORD_CONFIG } from "../../../../config/password.config.js";

import type {
    IPasswordService,
} from "../../domain/services/password.service.interface.js";

import { ValidationError } from "../../../../shared/errors/index.js";
import { ErrorMessage } from "../../../../shared/constants/enums/index.js";

export class BcryptPasswordService
    implements IPasswordService {
    async hash(password: string): Promise<string> {
        if (
            Buffer.byteLength(password, "utf8") >
            PASSWORD_CONFIG.MAX_BYTES
        ) {
            throw new ValidationError(
                ErrorMessage.PASSWORD_TOO_LONG
            );
        }

        return bcrypt.hash(
            password,
            PASSWORD_CONFIG.SALT_ROUNDS
        );
    }

    async compare(
        password: string,
        passwordHash: string
    ): Promise<boolean> {
        if (
            Buffer.byteLength(password, "utf8") >
            PASSWORD_CONFIG.MAX_BYTES
        ) {
            return false;
        }

        return bcrypt.compare(password, passwordHash);
    }
}