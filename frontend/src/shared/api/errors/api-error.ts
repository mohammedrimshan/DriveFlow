import axios from "axios";
import { API_ERROR_MESSAGES } from "@/shared/constants/messages";
import type { ApiError, ApiErrorKind } from "@/shared/types/api-error-types";
import type { ApiErrorResponse, ApiValidationError } from "@/shared/types/api-types";
import { cancelledApiError } from "./session-errors";
export { cancelledApiError, sessionChangedError } from "./session-errors";

export class ApiConfigurationError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isValidationError(value: unknown): value is ApiValidationError {
  return isRecord(value) && typeof value.field === "string" && typeof value.message === "string";
}

function readErrorEnvelope(data: unknown, status: number): ApiErrorResponse | undefined {
  if (!isRecord(data) || data.success !== false || data.statusCode !== status ||
      typeof data.errorCode !== "string" || typeof data.message !== "string") return undefined;

  const errors: unknown = data.errors;
  if (errors !== undefined && (!Array.isArray(errors) || !errors.every(isValidationError))) {
    return undefined;
  }

  return {
    success: false,
    statusCode: status,
    errorCode: data.errorCode,
    message: data.message,
    ...(errors && { errors: errors.map(({ field, message }) => ({ field, message })) }),
  };
}

function readRetryAfter(value: unknown): number | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const seconds = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - Date.now()) / 1000);
  return Number.isFinite(seconds) ? Math.max(0, seconds) : undefined;
}

const normalizedKinds: ApiErrorKind[] = [
  "http", "validation", "network", "timeout", "cancelled", "configuration", "unexpected",
  "session-changed", "registration-session", "registration-conflict",
];

export function normalizeApiError(error: unknown): ApiError {
  const kind = isRecord(error) && normalizedKinds.find(value => value === error.kind);
  if (kind && isRecord(error) && typeof error.message === "string") {
    return {
      kind,
      message: error.message,
      ...(typeof error.statusCode === "number" && { statusCode: error.statusCode }),
      ...(typeof error.errorCode === "string" && { errorCode: error.errorCode }),
      ...(typeof error.retryAfterSeconds === "number" && { retryAfterSeconds: error.retryAfterSeconds }),
      ...(Array.isArray(error.errors) && error.errors.every(isValidationError) && {
        errors: error.errors.map(({ field, message }) => ({ field, message })),
      }),
    };
  }
  if (axios.isCancel(error)) return cancelledApiError();
  if (error instanceof ApiConfigurationError) {
    return { kind: "configuration", message: API_ERROR_MESSAGES.configuration };
  }
  if (axios.isAxiosError<unknown, unknown>(error)) {
    if (error.response) {
      const { data, status, headers } = error.response;
      const envelope = readErrorEnvelope(data, status);
      const retryAfter = Object.entries(headers).find(([name]) => name.toLowerCase() === "retry-after")?.[1];
      const retryAfterSeconds = readRetryAfter(retryAfter);
      return {
        kind: envelope?.errors || envelope?.errorCode === "VALIDATION_ERROR" ? "validation" : "http",
        statusCode: status,
        message: envelope?.message ?? API_ERROR_MESSAGES.http,
        ...(envelope && { errorCode: envelope.errorCode }),
        ...(envelope?.errors && { errors: envelope.errors }),
        ...(retryAfterSeconds !== undefined && { retryAfterSeconds }),
      };
    }
    if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
      return { kind: "timeout", message: API_ERROR_MESSAGES.timeout };
    }
    if (error.code === "ERR_NETWORK") return { kind: "network", message: API_ERROR_MESSAGES.network };
  }
  return { kind: "unexpected", message: API_ERROR_MESSAGES.unexpected };
}
