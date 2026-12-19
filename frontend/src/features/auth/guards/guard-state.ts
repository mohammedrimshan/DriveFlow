import { authUserSchema, type AuthUser } from "../schemas/auth-user-schema";
import type { AuthLifecycleState } from "../session/auth-lifecycle";

export type AuthenticatedUserState =
  | Exclude<AuthLifecycleState, { status: "authenticated" }>
  | { status: "authenticated"; generation: number; user: AuthUser }
  | { status: "inconsistent-identity" };

export function resolveAuthenticatedUser(
  lifecycle: AuthLifecycleState,
  cachedIdentity: unknown,
  currentGeneration: boolean,
): AuthenticatedUserState {
  if (lifecycle.status !== "authenticated") return lifecycle;
  if (!currentGeneration) return { status: "inconsistent-identity" };

  const identity = authUserSchema.safeParse(cachedIdentity);
  if (!identity.success || identity.data.accountStatus !== "ACTIVE") return { status: "inconsistent-identity" };
  return { ...lifecycle, user: identity.data };
}
