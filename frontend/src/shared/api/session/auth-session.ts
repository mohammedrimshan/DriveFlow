import { createRefreshCoordinator } from "./refresh-coordinator";

export const authSession = createRefreshCoordinator(async () => {
  const { sendAuthRefresh } = await import("../clients/refresh-client");
  return sendAuthRefresh();
});

const transitionListeners = new Set<() => void>();

export function subscribeToAuthTransitions(listener: () => void): () => void {
  transitionListeners.add(listener);
  return () => { transitionListeners.delete(listener); };
}

export function runAuthSessionTransition<T>(changeSession: () => Promise<T>): Promise<T> {
  const transition = authSession.runSessionTransition(changeSession);
  for (const listener of transitionListeners) listener();
  return transition;
}
