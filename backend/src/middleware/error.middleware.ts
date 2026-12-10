import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import mongoose from "mongoose";
import multer from "multer";

import {
  AppError,
  ValidationError,
} from "../shared/errors/index.js";

import {
  HttpStatusCode,
  ErrorMessage,
  ErrorCode,
} from "../shared/constants/enums/index.js";

import {
  sendErrorResponse,
} from "../shared/responses/index.js";

export const errorMiddleware: ErrorRequestHandler = (
  error: unknown,
  _req,
  res,
  next,
): void => {
  if (res.headersSent) {
    next(error);
    return;
  }

  // Custom validation errors
  if (
    error instanceof ValidationError &&
    error.isOperational
  ) {
    sendErrorResponse(
      res,
      error.statusCode,
      error.message,
      error.errorCode,
      error.errors,
    );
    return;
  }

  // Custom application errors
  if (error instanceof AppError && error.isOperational) {
    sendErrorResponse(
      res,
      error.statusCode,
      error.message,
      error.errorCode,
    );
    return;
  }

  // Zod validation errors
  if (error instanceof ZodError) {
    const errors = error.issues.map((issue) => ({
      field: issue.path.map(String).join("."),
      message: issue.message,
    }));

    sendErrorResponse(
      res,
      HttpStatusCode.BAD_REQUEST,
      ErrorMessage.VALIDATION_FAILED,
      ErrorCode.VALIDATION_ERROR,
      errors,
    );
    return;
  }

  // Mongoose validation errors
  if (error instanceof mongoose.Error.ValidationError) {
    sendErrorResponse(
      res,
      HttpStatusCode.BAD_REQUEST,
      ErrorMessage.VALIDATION_FAILED,
      ErrorCode.VALIDATION_ERROR,
    );
    return;
  }

  // Invalid MongoDB ObjectId
  if (
    error instanceof mongoose.Error.CastError &&
    error.kind === "ObjectId"
  ) {
    sendErrorResponse(
      res,
      HttpStatusCode.BAD_REQUEST,
      ErrorMessage.INVALID_ID,
      ErrorCode.INVALID_ID,
    );
    return;
  }

  // Other Mongoose casting errors
  if (error instanceof mongoose.Error.CastError) {
    sendErrorResponse(
      res,
      HttpStatusCode.BAD_REQUEST,
      ErrorMessage.VALIDATION_FAILED,
      ErrorCode.VALIDATION_ERROR,
    );
    return;
  }

  // MongoDB duplicate key error
  if (
    error instanceof mongoose.mongo.MongoServerError &&
    error.code === 11000
  ) {
    sendErrorResponse(
      res,
      HttpStatusCode.CONFLICT,
      ErrorMessage.RESOURCE_ALREADY_EXISTS,
      ErrorCode.DUPLICATE_RESOURCE,
    );
    return;
  }

  // Multer upload errors
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      sendErrorResponse(
        res,
        HttpStatusCode.PAYLOAD_TOO_LARGE,
        ErrorMessage.FILE_TOO_LARGE,
        ErrorCode.FILE_TOO_LARGE,
      );
      return;
    }

    if (error.code === "LIMIT_UNEXPECTED_FILE") {
      sendErrorResponse(
        res,
        HttpStatusCode.BAD_REQUEST,
        ErrorMessage.UNEXPECTED_FILE,
        ErrorCode.FILE_UPLOAD_ERROR,
      );
      return;
    }

    sendErrorResponse(
      res,
      HttpStatusCode.BAD_REQUEST,
      ErrorMessage.FILE_UPLOAD_FAILED,
      ErrorCode.FILE_UPLOAD_ERROR,
    );
    return;
  }

  // Invalid JSON request body
  if (
    error instanceof SyntaxError &&
    "type" in error &&
    error.type === "entity.parse.failed"
  ) {
    sendErrorResponse(
      res,
      HttpStatusCode.BAD_REQUEST,
      ErrorMessage.INVALID_JSON,
      ErrorCode.INVALID_JSON,
    );
    return;
  }

  // Unexpected server errors
  console.error("Unhandled application error", {
    name:
      error instanceof Error
        ? error.name
        : "UnknownError",
  });

  sendErrorResponse(
    res,
    HttpStatusCode.INTERNAL_SERVER_ERROR,
    ErrorMessage.INTERNAL_SERVER_ERROR,
    ErrorCode.INTERNAL_SERVER_ERROR,
  );
};