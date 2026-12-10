import type { Response } from "express";

import {
  HttpStatusCode,
  SuccessMessage,
} from "../constants/enums/index.js";

import type {
  ISuccessResponse,
} from "./api-response.js";

export const sendSuccessResponse = <T>(
  res: Response,
  statusCode: HttpStatusCode = HttpStatusCode.OK,
  message: SuccessMessage = SuccessMessage.DATA_FETCHED,
  data?: T,
): Response => {
  if (statusCode === HttpStatusCode.NO_CONTENT) {
    return res.status(statusCode).end();
  }

  const response: ISuccessResponse<T> = {
    success: true,
    statusCode,
    message,
    ...(data !== undefined && { data }),
  };

  return res.status(statusCode).json(response);
};