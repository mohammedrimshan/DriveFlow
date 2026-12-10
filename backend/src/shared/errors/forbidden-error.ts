import { AppError } from "./app-error.js";
import {
  HttpStatusCode,
  ErrorCode,
  ErrorMessage,
} from "../constants/enums/index.js";

export class ForbiddenError extends AppError {
  constructor(
    message: string = ErrorMessage.FORBIDDEN,
  ) {
    super(
      message,
      HttpStatusCode.FORBIDDEN,
      ErrorCode.AUTHORIZATION_ERROR,
    );
  }
}