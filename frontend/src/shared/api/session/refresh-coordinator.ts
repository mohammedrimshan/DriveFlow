import type { AxiosRequestConfig } from "axios";
import { cancelledApiError, sessionChangedError } from "@/shared/api/errors/session-errors";
import type { ApiError } from "@/shared/types/api-error-types";
import { notifySessionExpired } from "./session-events";

const rejectedRefreshCodes = new Set([
  "AUTHENTICATION_ERROR", "INVALID_REFRESH_TOKEN", "REFRESH_TOKEN_EXPIRED",
  "SESSION_NOT_FOUND", "SESSION_REVOKED", "SESSION_EXPIRED",
]);

export interface SessionSnapshot {
  generation: number;
  revision: number;
}

export function createRefreshCoordinator(sendRefresh: () => Promise<unknown>) {
  let generation = 0;
  let revision = 0;
  let expiredError: ApiError | undefined;
  let inFlight: Promise<void> | undefined;
  let transitions = 0;
  let transitionTail = Promise.resolve();

  function isCurrent(snapshot: SessionSnapshot): boolean {
    return snapshot.generation === generation && transitions === 0 && !expiredError;
  }

  function assertCurrent(snapshot: SessionSnapshot): void {
    if (!isCurrent(snapshot)) throw sessionChangedError();
  }

  function capture(): { snapshot: SessionSnapshot } | { error: ApiError } {
    if (transitions > 0) return { error: sessionChangedError() };
    if (expiredError) return { error: expiredError };
    return { snapshot: { generation, revision } };
  }

  function expire(snapshot: SessionSnapshot, error: ApiError): void {
    assertCurrent(snapshot);
    expiredError = error;
    notifySessionExpired({ type: "expired", generation, error });
  }

  async function refresh(snapshot: SessionSnapshot): Promise<void> {
    assertCurrent(snapshot);
    if (inFlight) return inFlight;
    if (snapshot.revision !== revision) return;

    const operation = Promise.resolve().then(async () => {
      assertCurrent(snapshot);
      try {
        await sendRefresh();
      } catch (cause) {
        assertCurrent(snapshot);
        const { normalizeApiError } = await import("@/shared/api/errors/api-error");
        assertCurrent(snapshot);
        const error = normalizeApiError(cause);
        if ((error.statusCode === 401 && error.errorCode && rejectedRefreshCodes.has(error.errorCode)) ||
            (error.statusCode === 403 && error.errorCode === "ACCOUNT_BLOCKED")) {
          expire(snapshot, error);
        }
        throw error;
      }
      assertCurrent(snapshot);
      revision++;
    });
    inFlight = operation.finally(() => { inFlight = undefined; });
    return inFlight;
  }

  function runSessionTransition<T>(changeSession: () => Promise<T>): Promise<T> {
    // Use for login, logout and replacement. Drain refresh before sending another cookie-writing request.
    generation++;
    revision = 0;
    transitions++;
    expiredError = undefined;
    const pendingRefresh = inFlight?.catch(() => undefined);
    const operation = transitionTail.then(async () => {
      await pendingRefresh;
      return changeSession();
    }).finally(() => { transitions--; });
    transitionTail = operation.then(() => undefined, () => undefined);
    return operation;
  }

  return {
    snapshot: (): SessionSnapshot | undefined => transitions === 0 ? { generation, revision } : undefined,
    capture,
    isCurrent,
    assertCurrent,
    expire,
    refresh,
    runSessionTransition,
  };
}

export type RefreshCoordinator = ReturnType<typeof createRefreshCoordinator>;

export function waitForRefresh(refresh: Promise<void>, signal: AxiosRequestConfig["signal"]): Promise<void> {
  if (!signal?.addEventListener) return refresh;
  return new Promise((resolve, reject) => {
    const cancel = () => reject(cancelledApiError());
    signal.addEventListener?.("abort", cancel, { once: true });
    if (signal.aborted) cancel();
    void refresh.then(resolve, reject).finally(() => signal.removeEventListener?.("abort", cancel));
  });
}
