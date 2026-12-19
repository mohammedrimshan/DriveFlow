import type { AxiosRequestConfig } from "axios";
import { cancelledApiError, sessionChangedError } from "@/shared/api/errors/session-errors";
import type { ApiError } from "@/shared/types/api-error-types";
import { notifySessionExpired } from "./session-events";
import type { AuthCoordinationState, CrossTabAuthCoordinator } from "./cross-tab-auth-coordinator";

const rejectedRefreshCodes = new Set([
  "AUTHENTICATION_ERROR", "INVALID_REFRESH_TOKEN", "REFRESH_TOKEN_EXPIRED",
  "SESSION_NOT_FOUND", "SESSION_REVOKED", "SESSION_EXPIRED",
]);

export interface SessionSnapshot {
  generation: number;
  revision: number;
  shared?: AuthCoordinationState;
}

export function createRefreshCoordinator(sendRefresh: () => Promise<unknown>, cross?: CrossTabAuthCoordinator) {
  let generation = 0;
  let revision = 0;
  let expiredError: ApiError | undefined;
  let inFlight: Promise<void> | undefined;
  let transitions = 0;
  let transitionTail = Promise.resolve();

  function isCurrent(snapshot: SessionSnapshot): boolean {
    try { assertCurrent(snapshot); return true; } catch { return false; }
  }

  function assertCurrent(snapshot: SessionSnapshot): void {
    if (snapshot.shared) cross?.assertEpoch(snapshot.shared);
    if (snapshot.generation !== generation || transitions !== 0 || expiredError) throw sessionChangedError();
  }

  function capture(): { snapshot: SessionSnapshot } | { error: ApiError } {
    const owner = generation;
    let shared: AuthCoordinationState | undefined;
    try { shared = cross?.read(); } catch (error) { return { error: error as ApiError }; }
    if (owner !== generation || transitions > 0) return { error: sessionChangedError() };
    if (expiredError) return { error: expiredError };
    return { snapshot: { generation, revision, shared } };
  }

  function expire(snapshot: SessionSnapshot, error: ApiError): void {
    assertCurrent(snapshot);
    expiredError = error;
    notifySessionExpired({ type: "expired", generation, error });
    if (cross && snapshot.shared) void cross.invalidate(snapshot.shared).catch(() => undefined);
  }

  async function refresh(snapshot: SessionSnapshot): Promise<void> {
    assertCurrent(snapshot);
    if (inFlight) return inFlight;
    if (!cross && snapshot.revision !== revision) return;

    const operation = Promise.resolve().then(async () => {
      assertCurrent(snapshot);
      try {
        if (cross && snapshot.shared) {
          await cross.refresh(snapshot.shared, async () => {
            await sendRefresh();
          }, async cause => {
            const { normalizeApiError } = await import("@/shared/api/errors/api-error");
            const error = normalizeApiError(cause);
            if (isRejectedRefresh(error)) return "rejected";
            return error.statusCode === 429 ? "retryable" : "uncertain";
          }, () => assertCurrent(snapshot));
        } else await sendRefresh();
      } catch (cause) {
        assertCurrent(snapshot);
        const { normalizeApiError } = await import("@/shared/api/errors/api-error");
        assertCurrent(snapshot);
        const error = normalizeApiError(cause);
        if (isRejectedRefresh(error)) {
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

  function runSessionTransition<T>(changeSession: () => Promise<T>, kind: "login" | "logout" = "login"): Promise<T> {
    // Use for login, logout and replacement. Drain refresh before sending another cookie-writing request.
    let shared: AuthCoordinationState | undefined;
    let captureError: unknown;
    try { shared = cross?.captureIntent(); } catch (error) { captureError = error; }
    generation++;
    revision = 0;
    transitions++;
    expiredError = undefined;
    const pendingRefresh = inFlight?.catch(() => undefined);
    const operation = transitionTail.then(async () => {
      await pendingRefresh;
      if (captureError) throw captureError;
      if (cross && shared) return cross.transition(shared, kind, changeSession);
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
    coordinated: Boolean(cross),
    waitForTransitions: () => transitionTail,
    invalidateExternal() {
      generation++;
      revision = 0;
      expiredError = undefined;
    },
    async transport<T>(snapshot: SessionSnapshot, operation: () => Promise<T>, signal: AxiosRequestConfig["signal"]) {
      if (!cross || !snapshot.shared) return operation();
      return cross.transport(snapshot.shared, async state => {
        assertCurrent(snapshot);
        snapshot.shared = state;
        return operation();
      }, signal);
    },
  };
}

function isRejectedRefresh(error: ApiError): boolean {
  return (error.statusCode === 401 && Boolean(error.errorCode && rejectedRefreshCodes.has(error.errorCode))) ||
    (error.statusCode === 403 && error.errorCode === "ACCOUNT_BLOCKED");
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
