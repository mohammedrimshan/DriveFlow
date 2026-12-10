import type { RequestHandler } from "express";

import {
  NotFoundError,
} from "../shared/errors/index.js";

import {
  ErrorMessage,
} from "../shared/constants/enums/index.js";

export const notFoundMiddleware: RequestHandler = (
  _req,
  _res,
  next,
): void => {
  next(
    new NotFoundError(
      ErrorMessage.ROUTE_NOT_FOUND,
    ),
  );
};