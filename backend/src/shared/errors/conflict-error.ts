import { AppError } from "./app-error.js";
import {
  HttpStatusCode,
  ErrorCode,
  ErrorMessage,
} from "../constants/enums/index.js";

export class ConflictError extends AppError {
  constructor(
    message: string = ErrorMessage.STUDENT_ALREADY_EXISTS,
  ) {
    super(
      message,
      HttpStatusCode.CONFLICT,
      ErrorCode.DUPLICATE_RESOURCE,
    );
  }
}