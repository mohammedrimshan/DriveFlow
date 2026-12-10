import type {
    IAuthContext,
} from "../interfaces/auth-context.interface.js";

declare global {
    namespace Express {
        interface Request {
            auth?: IAuthContext;
        }
    }
}

export {};