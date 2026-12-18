import { API_ERROR_MESSAGES } from "@/shared/constants/messages";
import type { ApiError } from "@/shared/types/api-error-types";

export function cancelledApiError(): ApiError {
  return { kind: "cancelled", message: API_ERROR_MESSAGES.cancelled };
}

export function sessionChangedError(): ApiError {
  return { kind: "session-changed", message: API_ERROR_MESSAGES.sessionChanged };
}
