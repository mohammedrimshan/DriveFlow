import axios, { type AxiosInstance, type AxiosRequestTransformer, type InternalAxiosRequestConfig } from "axios";
import { cancelledApiError, normalizeApiError, sessionChangedError } from "@/shared/api/errors/api-error";
import { waitForRefresh, type RefreshCoordinator, type SessionSnapshot } from "@/shared/api/session/refresh-coordinator";
import { API_ENDPOINTS } from "@/shared/constants/api-endpoints";
import type { ApiError } from "@/shared/types/api-error-types";
import { accountCacheBoundary } from "@/shared/api/session/cache-boundary";

declare module "axios" {
  interface AxiosRequestConfig {
    /** Only opt in for a protected, read-only endpoint. */
    authReplay?: "protected-read" | "disabled";
  }
}

interface RequestOwnership {
  snapshot: SessionSnapshot;
  retried: boolean;
}

class RequestBlocked extends Error {
  readonly apiError: ApiError;

  constructor(apiError: ApiError) {
    super(apiError.message);
    this.apiError = apiError;
  }
}

const separateEndpoints = new Set([
  ...[API_ENDPOINTS.auth.login, API_ENDPOINTS.auth.logout, API_ENDPOINTS.auth.refresh]
    .map(({ method, url }) => `${method} ${url}`),
  "POST /auth/register/staff",
  "POST /auth/register/student",
  "GET /health",
  "HEAD /health",
]);
const refreshableAccessCodes = new Set(["AUTHENTICATION_ERROR", "ACCESS_TOKEN_EXPIRED", "INVALID_ACCESS_TOKEN"]);
const endedSessionCodes = new Set(["SESSION_NOT_FOUND", "SESSION_REVOKED", "SESSION_EXPIRED"]);
const readMethods = new Set(["GET", "HEAD"]);
const installed = new WeakMap<AxiosInstance, () => void>();

function endpointPath(config: InternalAxiosRequestConfig): string {
  try {
    return decodeURIComponent(new URL(config.url ?? "", "https://relative.invalid").pathname)
      .toLowerCase().replace(/\/+$/, "");
  } catch {
    return "";
  }
}

function canReplay(config: InternalAxiosRequestConfig): boolean {
  if (config.authReplay !== "protected-read" || !readMethods.has(config.method?.toUpperCase() ?? "GET") ||
      config.data != null) return false;

  const path = endpointPath(config);
  const [, module, resource] = path.split("/");
  if (module === "auth") return path === API_ENDPOINTS.auth.me.url;
  if (module === "otp" || (module === "students" && resource === "drafts")) return false;
  return Boolean(module);
}

function isSeparateRequest(config: InternalAxiosRequestConfig): boolean {
  return separateEndpoints.has(`${config.method?.toUpperCase() ?? "GET"} ${endpointPath(config)}`);
}

function throwIfCancelled(config: InternalAxiosRequestConfig): void {
  if (config.signal?.aborted || config.cancelToken?.reason) throw cancelledApiError();
}

export function installAuthInterceptor(client: AxiosInstance, session: RefreshCoordinator): () => void {
  const existing = installed.get(client);
  if (existing) return existing;

  const owners = new WeakMap<InternalAxiosRequestConfig, RequestOwnership>();
  const replayOwners = new WeakMap<AxiosRequestTransformer, RequestOwnership>();
  const separateRequests = new WeakSet<InternalAxiosRequestConfig>();

  const requestId = client.interceptors.request.use((config) => {
    if (isSeparateRequest(config)) {
      if (session.coordinated && ["/auth/login", "/auth/logout", "/auth/refresh"].includes(endpointPath(config))) {
        throw new RequestBlocked(sessionChangedError());
      }
      separateRequests.add(config);
      return config;
    }

    if (config.signal?.aborted || config.cancelToken?.reason) {
      throw new RequestBlocked(cancelledApiError());
    }
    const transformer = config.transformRequest;
    const replay = typeof transformer === "function" ? replayOwners.get(transformer) : undefined;
    if (replay && typeof transformer === "function") {
      replayOwners.delete(transformer);
      if (!session.isCurrent(replay.snapshot)) throw new RequestBlocked(sessionChangedError());
      owners.set(config, replay);
    } else {
      const capture = session.capture();
      if ("error" in capture) throw new RequestBlocked(capture.error);
      owners.set(config, { snapshot: capture.snapshot, retried: false });
    }
    if (session.coordinated) {
      try { accountCacheBoundary.capture(); } catch { throw new RequestBlocked(sessionChangedError()); }
      const owner = owners.get(config)!;
      const adapter = axios.getAdapter(config.adapter ?? client.defaults.adapter);
      config.adapter = request => {
        // Replays must wrap the original adapter, never a previously held shared lock.
        request.adapter = adapter;
        return session.transport(owner.snapshot, () => adapter(request), request.signal);
      };
    }
    return config;
  }, undefined, { synchronous: true });

  const responseId = client.interceptors.response.use((response) => {
    const owner = owners.get(response.config);
    if (owner) session.assertCurrent(owner.snapshot);
    else if (!separateRequests.has(response.config) || !isSeparateRequest(response.config)) {
      throw sessionChangedError();
    }
    return response;
  }, async (cause: unknown) => {
    if (cause instanceof RequestBlocked) throw cause.apiError;
    if (axios.isCancel(cause)) throw cancelledApiError();

    const transportError = axios.isAxiosError<unknown, unknown>(cause) ? cause : undefined;
    const config = transportError?.config ?? transportError?.response?.config;
    const owner = config && owners.get(config);
    if (config && owner) {
      throwIfCancelled(config);
      session.assertCurrent(owner.snapshot);
    } else if (transportError?.response && (!config || !separateRequests.has(config) || !isSeparateRequest(config))) {
      throw sessionChangedError();
    }

    const error = normalizeApiError(cause);
    if (!config || !owner) throw error;
    if (error.statusCode === 401 && error.errorCode && endedSessionCodes.has(error.errorCode) ||
        error.statusCode === 403 && error.errorCode === "ACCOUNT_BLOCKED") {
      session.expire(owner.snapshot, error);
    }
    if (owner.retried || error.statusCode !== 401 ||
        !error.errorCode || !refreshableAccessCodes.has(error.errorCode) || !canReplay(config)) throw error;

    await waitForRefresh(session.refresh(owner.snapshot), config.signal);
    throwIfCancelled(config);
    session.assertCurrent(owner.snapshot);

    // Axios has already transformed the body. The one-use transformer carries replay ownership privately.
    const transformed: AxiosRequestTransformer = (data: unknown) => data;
    replayOwners.set(transformed, { snapshot: owner.snapshot, retried: true });
    return client.request({ ...config, transformRequest: transformed });
  });

  const uninstall = () => {
    if (installed.get(client) !== uninstall) return;
    client.interceptors.request.eject(requestId);
    client.interceptors.response.eject(responseId);
    installed.delete(client);
  };
  installed.set(client, uninstall);
  return uninstall;
}
