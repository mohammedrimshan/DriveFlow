import { API_ERROR_MESSAGES } from "@/shared/constants/messages";
import { cancelledApiError, sessionChangedError } from "../errors/session-errors";
import type { ApiError } from "@/shared/types/api-error-types";

export const AUTH_SYNC_KEY = "driveflow:auth:v1";
const LOCK_TIMEOUT = 30_000;
type Operation = "login" | "logout" | "refresh" | "invalidated" | null;
export interface AuthCoordinationState {
  version: 1;
  epoch: string;
  revision: number;
  sequence: number;
  phase: "settled" | "pending" | "uncertain";
  operation: Operation;
}

const initial: AuthCoordinationState = {
  version: 1, epoch: "initial", revision: 0, sequence: 0, phase: "settled", operation: null,
};
const operations = new Set<unknown>(["login", "logout", "refresh", "invalidated", null]);
const phases = new Set<unknown>(["settled", "pending", "uncertain"]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validState(value: unknown): value is AuthCoordinationState {
  if (!value || typeof value !== "object") return false;
  const state = value as Record<string, unknown>;
  return Object.keys(state).length === 6 && state.version === 1 &&
    typeof state.epoch === "string" && (state.epoch === "initial" || uuid.test(state.epoch)) &&
    typeof state.revision === "number" && Number.isSafeInteger(state.revision) && state.revision >= 0 &&
    typeof state.sequence === "number" && Number.isSafeInteger(state.sequence) && state.sequence >= 0 &&
    phases.has(state.phase) && operations.has(state.operation);
}

export function coordinationError(): ApiError {
  return { kind: "configuration", message: API_ERROR_MESSAGES.authCoordination };
}

export interface AuthCoordinationEnvironment {
  read(): string | null;
  write(value: string): void;
  lock<T>(mode: LockMode, signal: AbortSignal, operation: () => Promise<T>): Promise<T>;
  randomId(): string;
  notify(event: unknown): void;
  subscribe(listener: (event?: unknown) => void): () => void;
}

type Signal = { aborted: boolean; addEventListener?: AbortSignal["addEventListener"]; removeEventListener?: AbortSignal["removeEventListener"] };

export function createCrossTabAuthCoordinator(environment: AuthCoordinationEnvironment | undefined, timeout = LOCK_TIMEOUT) {
  let observed = initial;
  let seen = false;
  const listeners = new Set<(state: AuthCoordinationState, previous: AuthCoordinationState) => void>();
  const failureListeners = new Set<() => void>();

  function read(): AuthCoordinationState {
    if (!environment) throw coordinationError();
    let state: unknown;
    try {
      const serialized = environment.read();
      state = serialized === null ? initial : JSON.parse(serialized);
    } catch { throw coordinationError(); }
    if (!validState(state) || (seen && (state.sequence < observed.sequence ||
      (state.sequence === observed.sequence && JSON.stringify(state) !== JSON.stringify(observed))))) {
      throw coordinationError();
    }
    const previous = observed;
    observed = state;
    const changed = seen && previous.sequence !== state.sequence;
    seen = true;
    if (changed) for (const listener of listeners) listener(state, previous);
    return state;
  }

  function write(state: AuthCoordinationState): AuthCoordinationState {
    if (!environment || !validState(state)) throw coordinationError();
    try { environment.write(JSON.stringify(state)); } catch { throw coordinationError(); }
    observed = state;
    seen = true;
    // Messages are wake-up hints only. The receiver reads and validates the shared record.
    try { environment.notify({ version: 1, type: "auth-state-changed", sequence: state.sequence }); } catch { /* Storage events also wake peers. */ }
    return state;
  }

  function update(state: AuthCoordinationState, change: Partial<AuthCoordinationState>) {
    const current = read();
    if (current.epoch !== state.epoch || current.sequence !== state.sequence) throw sessionChangedError();
    return write({ ...state, ...change, sequence: state.sequence + 1 });
  }

  async function locked<T>(mode: LockMode, operation: () => Promise<T>, signal?: Signal): Promise<T> {
    if (!environment) throw coordinationError();
    if (signal?.aborted) throw cancelledApiError();
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const timer = setTimeout(cancel, timeout);
    signal?.addEventListener?.("abort", cancel, { once: true });
    if (signal?.aborted) cancel();
    let acquired = false;
    try {
      return await environment.lock(mode, controller.signal, async () => {
        acquired = true;
        clearTimeout(timer);
        if (signal?.aborted) throw cancelledApiError();
        return operation();
      });
    } catch (error) {
      if (!controller.signal.aborted && acquired) throw error;
      throw signal?.aborted ? cancelledApiError() : coordinationError();
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener?.("abort", cancel);
    }
  }

  function assertEpoch(owner: AuthCoordinationState) {
    const state = read();
    if (state.epoch !== owner.epoch) throw sessionChangedError();
    return state;
  }
  function captureIntent() {
    const previous = observed;
    const wasSeen = seen;
    const current = read();
    if (wasSeen && previous.epoch !== current.epoch) throw sessionChangedError();
    return current;
  }

  function assertUsable(state: AuthCoordinationState) {
    if (state.phase !== "settled") throw coordinationError();
    if (state.operation === "logout" || state.operation === "invalidated") {
      throw { kind: "http", statusCode: 401, errorCode: "SESSION_REVOKED", message: API_ERROR_MESSAGES.sessionChanged } satisfies ApiError;
    }
  }

  async function transport<T>(owner: AuthCoordinationState, operation: (state: AuthCoordinationState) => Promise<T>, signal?: Signal) {
    return locked("shared", async () => {
      const state = assertEpoch(owner);
      assertUsable(state);
      const verify = () => {
        const current = assertEpoch(state);
        if (current.revision !== state.revision || current.sequence !== state.sequence) throw sessionChangedError();
      };
      return Promise.resolve().then(() => operation(state)).then(
        result => { verify(); return result; },
        error => { verify(); throw error; },
      );
    }, signal);
  }

  async function transition<T>(owner: AuthCoordinationState, kind: "login" | "logout", operation: () => Promise<T>) {
    return locked("exclusive", async () => {
      const state = assertEpoch(owner);
      if (kind === "login" && state.operation === "logout" && state.phase !== "settled") throw coordinationError();
      const pending = update(state, { epoch: environment!.randomId(), revision: 0, phase: "pending", operation: kind });
      try {
        const result = await operation();
        update(pending, { phase: result === false ? "uncertain" : "settled" });
        return result;
      } catch (error) {
        update(pending, { phase: "uncertain" });
        throw error;
      }
    });
  }

  async function refresh(owner: AuthCoordinationState, operation: () => Promise<void>, classify: (error: unknown) => Promise<"rejected" | "retryable" | "uncertain">, beforeStart?: () => void) {
    return locked("exclusive", async () => {
      const state = assertEpoch(owner);
      assertUsable(state);
      if (state.revision !== owner.revision) return;
      // A known retryable failure still consumes this queued refresh attempt.
      // A later request can take a fresh snapshot and try again deliberately.
      if (state.sequence !== owner.sequence && state.operation === "refresh") throw coordinationError();
      beforeStart?.();
      const pending = update(state, { phase: "pending", operation: "refresh" });
      try {
        await operation();
        update(pending, { phase: "settled", revision: state.revision + 1 });
      } catch (error) {
        const outcome = await classify(error);
        const settled = update(pending, { phase: outcome === "uncertain" ? "uncertain" : "settled", operation: outcome === "rejected" ? "invalidated" : "refresh" });
        if (outcome === "uncertain") for (const listener of listeners) listener(settled, pending);
        throw error;
      }
    });
  }

  async function reconcile() {
    const state = read();
    if (state.phase !== "pending") return state;
    return locked("exclusive", async () => {
      const current = read();
      if (current.phase !== "pending") return current;
      const uncertain = update(current, { phase: "uncertain" });
      for (const listener of listeners) listener(uncertain, current);
      return uncertain;
    });
  }

  async function invalidate(owner: AuthCoordinationState) {
    return locked("exclusive", async () => {
      const state = assertEpoch(owner);
      if (state.phase === "settled" && state.revision === owner.revision && state.operation !== "invalidated") {
        update(state, { operation: "invalidated" });
      }
    });
  }

  const unsubscribe = environment?.subscribe(event => {
    if (event !== undefined) {
      if (!event || typeof event !== "object") return;
      const value = event as Record<string, unknown>;
      if (Object.keys(value).length !== 3 || value.version !== 1 || value.type !== "auth-state-changed" ||
          typeof value.sequence !== "number" || !Number.isSafeInteger(value.sequence) || value.sequence < 0) return;
    }
    try { read(); } catch { for (const listener of failureListeners) listener(); }
  });

  return {
    read, captureIntent, assertEpoch, transport, transition, refresh, reconcile, invalidate,
    subscribe(listener: (state: AuthCoordinationState, previous: AuthCoordinationState) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    subscribeFailure(listener: () => void) {
      failureListeners.add(listener);
      return () => { failureListeners.delete(listener); };
    },
    dispose() { unsubscribe?.(); listeners.clear(); failureListeners.clear(); },
  };
}

export type CrossTabAuthCoordinator = ReturnType<typeof createCrossTabAuthCoordinator>;
