import { AUTH_SYNC_KEY, createCrossTabAuthCoordinator, type AuthCoordinationEnvironment } from "./cross-tab-auth-coordinator";

function browserEnvironment(): AuthCoordinationEnvironment | undefined {
  if (!window.isSecureContext || typeof navigator.locks?.request !== "function" ||
      typeof crypto === "undefined" || typeof crypto.randomUUID !== "function") return undefined;
  let storage: Storage;
  try {
    storage = window.localStorage;
    const probe = AUTH_SYNC_KEY + ":probe:" + crypto.randomUUID();
    storage.setItem(probe, "1");
    if (storage.getItem(probe) !== "1") return undefined;
    storage.removeItem(probe);
  } catch { return undefined; }
  let channel: BroadcastChannel | undefined;
  try { channel = new BroadcastChannel(AUTH_SYNC_KEY); } catch { /* Storage events remain available. */ }
  return {
    read: () => storage.getItem(AUTH_SYNC_KEY),
    write: value => storage.setItem(AUTH_SYNC_KEY, value),
    randomId: () => crypto.randomUUID(),
    lock: (mode, signal, operation) => navigator.locks.request(AUTH_SYNC_KEY, { mode, signal }, operation),
    notify: event => channel?.postMessage(event),
    subscribe(listener) {
      const message = (event: MessageEvent<unknown>) => { if (event.data !== undefined) listener(event.data); };
      const changed = (event: StorageEvent) => {
        if (event.storageArea === storage && (event.key === AUTH_SYNC_KEY || event.key === null)) listener();
      };
      channel?.addEventListener("message", message);
      window.addEventListener("storage", changed);
      return () => {
        channel?.removeEventListener("message", message);
        channel?.close();
        window.removeEventListener("storage", changed);
      };
    },
  };
}

// Server-side offline test runtimes have no shared browser cookie jar.
export const browserAuthCoordination = typeof window === "undefined" ? undefined : createCrossTabAuthCoordinator(browserEnvironment());
if (import.meta.hot) import.meta.hot.dispose(() => browserAuthCoordination?.dispose());
