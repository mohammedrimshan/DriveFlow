import type { ApiValidationError } from "./api-types";

export type ApiErrorKind = "http" | "validation" | "network" | "timeout" |
  "cancelled" | "configuration" | "unexpected" | "session-changed" |
  "registration-session" | "registration-conflict";

export interface ApiError {
  kind: ApiErrorKind;
  message: string;
  statusCode?: number;
  errorCode?: string;
  errors?: ApiValidationError[];
  retryAfterSeconds?: number;
}
