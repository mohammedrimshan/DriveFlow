import type { Request, Response } from "express";

import {
  HttpStatusCode,
  SuccessMessage,
  ErrorMessage,
  ErrorCode,
  ServerStatus,
  DatabaseStatus,
} from "../../../../shared/constants/enums/index.js";

import {
  sendSuccessResponse,
  sendErrorResponse,
} from "../../../../shared/responses/index.js";

import {
  isDatabaseConnected,
} from "../../../../infrastructure/database/mongodb/connection.js";

export const getHealth = (
  _req: Request,
  res: Response,
): void => {
  res.setHeader("Cache-Control", "no-store");

  const databaseConnected = isDatabaseConnected();

  if (!databaseConnected) {
    sendErrorResponse(
      res,
      HttpStatusCode.SERVICE_UNAVAILABLE,
      ErrorMessage.DATABASE_UNAVAILABLE,
      ErrorCode.DATABASE_UNAVAILABLE,
    );

    return;
  }

  sendSuccessResponse(
    res,
    HttpStatusCode.OK,
    SuccessMessage.HEALTH_CHECK_SUCCESS,
    {
      server: ServerStatus.UP,
      database: DatabaseStatus.CONNECTED,
      uptime: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    },
  );
};