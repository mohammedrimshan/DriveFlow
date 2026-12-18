import type { ApiError } from "@/shared/types/api-error-types";

export interface SessionExpirationEvent {
  type: "expired";
  generation: number;
  error: Readonly<ApiError>;
}

type SessionListener = (event: SessionExpirationEvent) => void;
const listeners = new Set<SessionListener>();

export function subscribeToSessionEvents(listener: SessionListener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function notifySessionExpired(event: SessionExpirationEvent): void {
  for (const listener of [...listeners]) {
    try {
      listener(event);
    } catch {
      // Observer failures must never change the shared refresh outcome.
    }
  }
}
