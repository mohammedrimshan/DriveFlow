import { HttpStatusCode } from "../constants/enums/http-status-code.enum.js";
import { ErrorCode } from "../constants/enums/error-code.enum.js";

export class AppError extends Error {
  constructor(
    message: string,
    public readonly statusCode: HttpStatusCode,
    public readonly errorCode: ErrorCode,
    public readonly isOperational: boolean = true,
  ) {
    super(message);

    this.name = "AppError";

    Error.captureStackTrace?.(this, this.constructor);
  }
}

