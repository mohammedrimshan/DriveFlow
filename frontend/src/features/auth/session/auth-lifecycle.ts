import { store, resetAccountApiState } from "@/app/store/store";
import { authSession, invalidateExternalAuthSession, subscribeToAuthTransitions } from "@/shared/api/session/auth-session";
import { browserAuthCoordination } from "@/shared/api/session/browser-auth-coordination";
import { subscribeToSessionEvents } from "@/shared/api/session/session-events";
import { accountCacheBoundary } from "@/shared/api/session/cache-boundary";
import { API_ERROR_MESSAGES, SESSION_MESSAGES } from "@/shared/constants/messages";
import { currentUserApi } from "../api/current-user-api";
import { resolveAuthenticatedUser } from "../guards/guard-state";

export type AuthLifecycleState =
  | { status: "initializing"; operation: "restore" | "transition" }
  | { status: "authenticated"; generation: number }
  | { status: "unauthenticated"; reason?: "logout" }
  | { status: "recoverable-failure"; operation: "restore" | "logout" | "sign-in"; message: string };

let state: AuthLifecycleState = { status: "initializing", operation: "restore" };
const listeners = new Set<() => void>();
let activeQuery: { unsubscribe(): void } | undefined;
let initialization: Promise<void> | undefined;
let started = false;
let reconciliation: Promise<void> | undefined;
let reconcileAgain = false;
const rejectedIdentityCodes = new Set([
  "AUTHENTICATION_ERROR", "ACCESS_TOKEN_EXPIRED", "INVALID_ACCESS_TOKEN",
  "SESSION_NOT_FOUND", "SESSION_REVOKED", "SESSION_EXPIRED",
  "INVALID_REFRESH_TOKEN", "REFRESH_TOKEN_EXPIRED",
]);

function publish(next: AuthLifecycleState): void {
  state = next;
  for (const listener of listeners) listener();
}

function releaseCurrentUser(): void {
  activeQuery?.unsubscribe();
  activeQuery = undefined;
}

export const getAuthLifecycleState = () => state;

export function subscribeToAuthLifecycle(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const unsubscribeTransition = subscribeToAuthTransitions(() => {
  releaseCurrentUser();
  publish({ status: "initializing", operation: "transition" });
});
const unsubscribeExpiration = subscribeToSessionEvents(() => {
  releaseCurrentUser();
  publish({ status: "unauthenticated" });
});

const unsubscribeCrossTab = browserAuthCoordination?.subscribe((next, previous) => {
  if (next.epoch !== previous.epoch || next.phase === "uncertain" ||
      next.operation === "invalidated" || previous.phase === "pending" && previous.operation !== "refresh") {
    if (started) void synchronize();
  }
});
const unsubscribeCoordinationFailure = browserAuthCoordination?.subscribeFailure(() => {
  publish({ status: "recoverable-failure", operation: "restore", message: SESSION_MESSAGES.coordinationFailed });
});

function onVisible() {
  if (document.visibilityState !== "visible" || !started) return;
  try {
    const shared = browserAuthCoordination?.read();
    if (shared?.phase === "pending") {
      if (shared.operation === "refresh" && state.status === "authenticated") {
        void browserAuthCoordination?.reconcile().catch(() => synchronize());
      } else void synchronize();
    }
  } catch { void synchronize(); }
}
if (typeof window !== "undefined") {
  window.addEventListener("focus", onVisible);
  window.addEventListener("pageshow", onVisible);
  document.addEventListener("visibilitychange", onVisible);
}

if (import.meta.hot) import.meta.hot.dispose(() => {
  releaseCurrentUser();
  unsubscribeTransition();
  unsubscribeExpiration();
  unsubscribeCrossTab?.();
  unsubscribeCoordinationFailure?.();
  if (typeof window !== "undefined") {
    window.removeEventListener("focus", onVisible);
    window.removeEventListener("pageshow", onVisible);
    document.removeEventListener("visibilitychange", onVisible);
  }
});

export function finishUnauthenticated(reason?: "logout"): void {
  releaseCurrentUser();
  publish(reason === "logout" ? { status: "unauthenticated", reason } : { status: "unauthenticated" });
}

export function reportLogoutFailure(): void {
  publish({ status: "recoverable-failure", operation: "logout", message: SESSION_MESSAGES.logoutFailed });
}

export async function confirmCurrentUser(generation: number, expectedId?: string): Promise<boolean> {
  if (!accountCacheBoundary.isCurrent(generation)) return false;
  releaseCurrentUser();
  const query = store.dispatch(currentUserApi.endpoints.currentUser.initiate(
    expectedId === undefined ? undefined : { expectedId },
    { subscribe: true, forceRefetch: true },
  ));
  activeQuery = query;
  try {
    const identity = await query.unwrap();
    browserAuthCoordination?.read();
    if (!accountCacheBoundary.isCurrent(generation) || (expectedId !== undefined && identity.id !== expectedId)) {
      return false;
    }
    publish({ status: "authenticated", generation });
    return true;
  } catch (cause) {
    if (!accountCacheBoundary.isCurrent(generation)) return false;
    if (expectedId !== undefined) {
      // The login service owns failure cleanup and user-facing feedback.
      return false;
    }
    // The base query provides normalized errors; RTK Query can additionally reject with an abort.
    const rejected = typeof cause === "object" && cause !== null &&
      "statusCode" in cause && "errorCode" in cause && typeof cause.errorCode === "string" &&
      ((cause.statusCode === 401 && rejectedIdentityCodes.has(cause.errorCode)) ||
        (cause.statusCode === 403 && cause.errorCode === "ACCOUNT_BLOCKED"));
    if (rejected) {
      resetAccountApiState();
      finishUnauthenticated();
    } else {
      if (browserAuthCoordination) {
        try {
          const shared = browserAuthCoordination.read();
          if (shared.phase !== "settled") {
            interrupted(shared.operation);
            return false;
          }
        } catch {
          publish({ status: "recoverable-failure", operation: "restore", message: SESSION_MESSAGES.coordinationFailed });
          return false;
        }
      }
      publish({ status: "recoverable-failure", operation: "restore", message:
        typeof cause === "object" && cause !== null && "message" in cause && cause.message === API_ERROR_MESSAGES.authCoordination ?
          SESSION_MESSAGES.coordinationFailed : SESSION_MESSAGES.restoreFailed });
    }
    return false;
  } finally {
    if (activeQuery === query && state.status !== "authenticated") releaseCurrentUser();
  }
}

function restore(): Promise<void> {
  if (initialization) return initialization;
  const generation = accountCacheBoundary.currentGeneration();
  if (!accountCacheBoundary.isCurrent(generation)) return Promise.resolve();
  publish({ status: "initializing", operation: "restore" });
  initialization = confirmCurrentUser(generation).then(() => undefined).finally(() => {
    initialization = undefined;
  });
  return initialization;
}

function interrupted(operation: string | null) {
  resetAccountApiState();
  releaseCurrentUser();
  if (operation === "logout") reportLogoutFailure();
  else publish({ status: "recoverable-failure", operation: "sign-in", message: SESSION_MESSAGES.interrupted });
}

function synchronize(): Promise<void> {
  if (!browserAuthCoordination) return restore();
  if (reconciliation) {
    reconcileAgain = true;
    return reconciliation;
  }
  const cross = browserAuthCoordination;
  reconciliation = Promise.resolve().then(async () => {
    do {
      reconcileAgain = false;
      try {
        await authSession.waitForTransitions();
        await initialization;
        const shared = await cross.reconcile();
        reconcileAgain = false;
        if (shared.phase !== "settled") interrupted(shared.operation);
        else if (shared.operation === "logout" || shared.operation === "invalidated") {
          resetAccountApiState();
          finishUnauthenticated(shared.operation === "logout" ? "logout" : undefined);
        } else {
          accountCacheBoundary.reopen(accountCacheBoundary.currentGeneration());
          await restore();
        }
      } catch {
        invalidateExternalAuthSession();
        publish({ status: "recoverable-failure", operation: "restore", message: SESSION_MESSAGES.coordinationFailed });
      }
    } while (reconcileAgain);
  }).finally(() => { reconciliation = undefined; });
  return reconciliation;
}

export function initializeAuthentication(): Promise<void> {
  if (started) return initialization ?? Promise.resolve();
  started = true;
  // A user-initiated transition may have started before the lazy initializer ran.
  if (state.status !== "initializing" || state.operation !== "restore") return Promise.resolve();
  return browserAuthCoordination ? synchronize() : restore();
}

export function retryAuthentication(): Promise<void> {
  if (state.status === "authenticated") {
    const identity = currentUserApi.endpoints.currentUser.select(undefined)(store.getState()).data;
    if (resolveAuthenticatedUser(state, identity, accountCacheBoundary.isCurrent(state.generation)).status !== "inconsistent-identity") {
      return Promise.resolve();
    }
    // Explicit recovery from a guard whose confirmed identity is missing or obsolete.
    invalidateExternalAuthSession();
    if (browserAuthCoordination) return synchronize();
    accountCacheBoundary.reopen(accountCacheBoundary.currentGeneration());
    return restore();
  }
  if (state.status !== "recoverable-failure" || state.operation !== "restore") return Promise.resolve();
  return browserAuthCoordination ? synchronize() : restore();
}

export function acknowledgeInterruptedSignIn(): void {
  if (state.status === "recoverable-failure" && state.operation === "sign-in") finishUnauthenticated();
}
