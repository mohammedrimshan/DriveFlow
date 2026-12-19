import type { BaseQueryFn } from "@reduxjs/toolkit/query";
import type { AxiosInstance } from "axios";
import { cancelledApiError, sessionChangedError } from "./errors/session-errors";
import type { createCacheBoundary } from "./session/cache-boundary";
import { API_ERROR_MESSAGES } from "@/shared/constants/messages";
import type { ApiError } from "@/shared/types/api-error-types";
import type { ApiQueryResult, ApiRequest, JsonValue } from "@/shared/types/api-request-types";
import { browserAuthCoordination } from "./session/browser-auth-coordination";

function isJson(value: unknown): value is JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJson);
  return typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype &&
    Object.values(value).every(isJson);
}

export function axiosBaseQuery(
  client: AxiosInstance | (() => Promise<AxiosInstance>),
  boundary: ReturnType<typeof createCacheBoundary>,
  allowRefresh: boolean,
): BaseQueryFn<ApiRequest, ApiQueryResult, ApiError> {
  return async (request, api) => {
    let owner: number | undefined;
    try {
      if (allowRefresh) browserAuthCoordination?.read();
      owner = boundary.capture();
      if (api.signal.aborted) return { error: cancelledApiError() };
      const { url, method, data, params, headers, timeout, authReplay } = request;
      if (timeout !== undefined && (!Number.isSafeInteger(timeout) || timeout <= 0)) {
        return { error: { kind: "configuration", message: API_ERROR_MESSAGES.configuration } };
      }
      const transport = typeof client === "function" && !("request" in client) ? await client() : client;
      if (!boundary.isCurrent(owner)) return { error: sessionChangedError() };
      if (api.signal.aborted) return { error: cancelledApiError() };
      const response = await transport.request<unknown>({
        url, method, data, params, signal: api.signal,
        headers: {
          ...(headers?.Accept !== undefined && { Accept: headers.Accept }),
          ...(headers?.["Content-Type"] !== undefined && { "Content-Type": headers["Content-Type"] }),
          ...(headers?.["If-Match"] !== undefined && { "If-Match": headers["If-Match"] }),
        },
        ...(timeout !== undefined && { timeout }),
        authReplay: allowRefresh ? authReplay : "disabled",
      });
      if (allowRefresh) browserAuthCoordination?.read();
      if (!boundary.isCurrent(owner)) return { error: sessionChangedError() };
      if (api.signal.aborted) return { error: cancelledApiError() };
      if (response.status === 204) return { data: { statusCode: 204, message: null, data: null } };
      const envelope = response.data;
      const payload = typeof envelope === "object" && envelope !== null && "data" in envelope ? envelope.data : null;
      if (typeof envelope === "object" && envelope !== null &&
          "success" in envelope && envelope.success === true &&
          "statusCode" in envelope && envelope.statusCode === response.status &&
          "message" in envelope && typeof envelope.message === "string" &&
          isJson(payload)) {
        return { data: { statusCode: response.status, message: envelope.message, data: payload } };
      }
      return { error: { kind: "unexpected", statusCode: response.status, message: API_ERROR_MESSAGES.malformedResponse } };
    } catch (error) {
      if (api.signal.aborted) return { error: cancelledApiError() };
      if (owner !== undefined && !boundary.isCurrent(owner)) return { error: sessionChangedError() };
      let normalized: ApiError;
      try {
        const { normalizeApiError } = await import("./errors/api-error");
        normalized = normalizeApiError(error);
      } catch {
        normalized = { kind: "unexpected", message: API_ERROR_MESSAGES.unexpected };
      }
      if (api.signal.aborted) return { error: cancelledApiError() };
      if (owner !== undefined && !boundary.isCurrent(owner)) return { error: sessionChangedError() };
      return { error: normalized };
    }
  };
}
