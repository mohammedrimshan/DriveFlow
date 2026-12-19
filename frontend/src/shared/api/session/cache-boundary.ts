import { sessionChangedError } from "@/shared/api/errors/session-errors";

export function createCacheBoundary() {
  let generation = 0;
  let blocked = false;

  return {
    currentGeneration: () => generation,
    capture() {
      if (blocked) throw sessionChangedError();
      return generation;
    },
    isCurrent(owner: number) {
      return !blocked && owner === generation;
    },
    invalidate() {
      blocked = true;
      return ++generation;
    },
    reopen(owner: number) {
      if (owner === generation) blocked = false;
    },
  };
}

export const accountCacheBoundary = createCacheBoundary();
export const registrationCacheBoundary = createCacheBoundary();
