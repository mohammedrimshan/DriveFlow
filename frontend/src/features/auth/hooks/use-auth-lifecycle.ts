import { useSyncExternalStore } from "react";
import { getAuthLifecycleState, subscribeToAuthLifecycle } from "../session/auth-lifecycle";

export function useAuthLifecycle() {
  return useSyncExternalStore(subscribeToAuthLifecycle, getAuthLifecycleState, getAuthLifecycleState);
}
