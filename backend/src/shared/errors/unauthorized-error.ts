import { AppError } from "./app-error.js";
import {
  HttpStatusCode,
  ErrorCode,
  ErrorMessage,
} from "../constants/enums/index.js";

export class UnauthorizedError extends AppError {
  constructor(
    message: string = ErrorMessage.UNAUTHORIZED,
  ) {
    super(
      message,
      HttpStatusCode.UNAUTHORIZED,
      ErrorCode.AUTHENTICATION_ERROR,
    );
  }
}