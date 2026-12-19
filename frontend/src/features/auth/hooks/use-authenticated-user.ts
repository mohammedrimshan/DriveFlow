import { useAppSelector } from "@/app/store/hooks";
import { accountCacheBoundary } from "@/shared/api/session/cache-boundary";
import { currentUserApi } from "../api/current-user-api";
import { resolveAuthenticatedUser } from "../guards/guard-state";
import { useAuthLifecycle } from "./use-auth-lifecycle";

const selectCurrentUser = currentUserApi.endpoints.currentUser.select(undefined);

export function useAuthenticatedUser() {
  const lifecycle = useAuthLifecycle();
  const identity = useAppSelector(selectCurrentUser).data;
  const currentGeneration = lifecycle.status === "authenticated" && accountCacheBoundary.isCurrent(lifecycle.generation);
  return resolveAuthenticatedUser(lifecycle, identity, currentGeneration);
}
