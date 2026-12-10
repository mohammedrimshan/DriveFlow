import type { Response } from "express";

import {
  HttpStatusCode,
  ErrorMessage,
  ErrorCode,
} from "../constants/enums/index.js";

import type {
  IValidationError,
} from "../interfaces/validation-error.interface.js";

import type {
  IErrorResponse,
} from "./api-response.js";

export const sendErrorResponse = (
  res: Response,
  statusCode: HttpStatusCode =
    HttpStatusCode.INTERNAL_SERVER_ERROR,
  message: string =
    ErrorMessage.INTERNAL_SERVER_ERROR,
  errorCode: ErrorCode =
    ErrorCode.INTERNAL_SERVER_ERROR,
  errors?: IValidationError[],
): Response => {
  const response: IErrorResponse = {
    success: false,
    statusCode,
    message,
    errorCode,
    ...(errors?.length && { errors }),
  };

  return res.status(statusCode).json(response);
};