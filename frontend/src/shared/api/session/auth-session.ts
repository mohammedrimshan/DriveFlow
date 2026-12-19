import { createRefreshCoordinator } from "./refresh-coordinator";
import { browserAuthCoordination } from "./browser-auth-coordination";

export const authSession = createRefreshCoordinator(async () => {
  const { sendAuthRefresh } = await import("../clients/refresh-client");
  return sendAuthRefresh();
}, browserAuthCoordination);

const transitionListeners = new Set<() => void>();

export function subscribeToAuthTransitions(listener: () => void): () => void {
  transitionListeners.add(listener);
  return () => { transitionListeners.delete(listener); };
}

export function runAuthSessionTransition<T>(changeSession: () => Promise<T>, kind: "login" | "logout" = "login"): Promise<T> {
  const transition = authSession.runSessionTransition(changeSession, kind);
  for (const listener of transitionListeners) listener();
  return transition;
}

export function invalidateExternalAuthSession(): void {
  authSession.invalidateExternal();
  for (const listener of transitionListeners) listener();
}

const unsubscribeCrossTab = browserAuthCoordination?.subscribe((state, previous) => {
  const sameAccountInvalidation = state.phase === "uncertain" && previous.phase !== "uncertain" ||
    state.operation === "invalidated" && previous.operation !== "invalidated";
  if (state.epoch !== previous.epoch || sameAccountInvalidation && authSession.snapshot() !== undefined) {
    invalidateExternalAuthSession();
  }
});
if (import.meta.hot) import.meta.hot.dispose(() => unsubscribeCrossTab?.());
const unsubscribeFailure = browserAuthCoordination?.subscribeFailure(invalidateExternalAuthSession);
if (import.meta.hot) import.meta.hot.dispose(() => unsubscribeFailure?.());
