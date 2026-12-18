import type { AxiosInstance } from "axios";
import { normalizeApiError } from "@/shared/api/errors/api-error";
import type { ApiError } from "@/shared/types/api-error-types";

const installed = new WeakMap<AxiosInstance, () => void>();

function classifyRegistrationError(error: ApiError): ApiError {
  if (error.statusCode === 401 && error.errorCode === "AUTHENTICATION_ERROR") {
    return { ...error, kind: "registration-session" };
  }
  if (error.statusCode === 409) return { ...error, kind: "registration-conflict" };
  return error;
}

export function installRegistrationInterceptor(client: AxiosInstance): () => void {
  const existing = installed.get(client);
  if (existing) return existing;

  const responseId = client.interceptors.response.use(undefined, (cause: unknown) => {
    return Promise.reject(classifyRegistrationError(normalizeApiError(cause)));
  });

  const uninstall = () => {
    if (installed.get(client) !== uninstall) return;
    client.interceptors.response.eject(responseId);
    installed.delete(client);
  };
  installed.set(client, uninstall);
  return uninstall;
}
