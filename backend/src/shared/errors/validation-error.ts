import { AppError } from "./app-error.js";
import {
  HttpStatusCode,
  ErrorCode,
  ErrorMessage,
} from "../constants/enums/index.js";

import type {
  IValidationError,
} from "../interfaces/validation-error.interface.js";

export class ValidationError extends AppError {
  constructor(
    message: string = ErrorMessage.VALIDATION_FAILED,
    public readonly errors: IValidationError[] = [],
  ) {
    super(
      message,
      HttpStatusCode.BAD_REQUEST,
      ErrorCode.VALIDATION_ERROR,
    );
  }
}