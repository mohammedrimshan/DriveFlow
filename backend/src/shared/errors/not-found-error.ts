import { AppError } from "./app-error.js";
import {
  HttpStatusCode,
  ErrorCode,
  ErrorMessage,
} from "../constants/enums/index.js";

export class NotFoundError extends AppError {
  constructor(message: string = ErrorMessage.RESOURCE_NOT_FOUND) {
    super(
      message,
      HttpStatusCode.NOT_FOUND,
      ErrorCode.RESOURCE_NOT_FOUND,
    );
  }
}