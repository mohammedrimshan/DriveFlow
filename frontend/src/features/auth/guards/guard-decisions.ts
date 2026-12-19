import { ROUTES, type RouteId, type RoutePath } from "@/shared/constants/routes";
import { SESSION_MESSAGES } from "@/shared/constants/messages";
import { canAccessRoute, ROUTE_POLICIES } from "@/shared/config/route-authorization";
import { captureIntendedRoute, resolveIntendedRoute } from "../utils/intended-route";
import type { AuthenticatedUserState } from "./guard-state";

export type GuardDecision =
  | { action: "outlet"; generation?: number }
  | { action: "loading"; operation: "restore" | "transition" }
  | { action: "recovery"; operation: "restore" | "logout" | "sign-in"; message: string }
  | { action: "redirect"; to: RoutePath; state?: { intendedDestination: RouteId } };

export function decideAuthGuard(auth: AuthenticatedUserState, pathname: string): GuardDecision {
  switch (auth.status) {
    case "authenticated": return { action: "outlet", generation: auth.generation };
    case "unauthenticated": return { action: "redirect", to: ROUTES.login, state: auth.reason === "logout" ? undefined : captureIntendedRoute(pathname) };
    case "initializing": return { action: "loading", operation: auth.operation };
    case "recoverable-failure": return { action: "recovery", operation: auth.operation, message: auth.message };
    case "inconsistent-identity": return { action: "recovery", operation: "restore", message: SESSION_MESSAGES.restoreFailed };
  }
}

export function decideGuestGuard(auth: AuthenticatedUserState, destination: "login" | "forgotPassword", navigationState: unknown): GuardDecision {
  if (auth.status === "authenticated") return { action: "redirect", to: resolveIntendedRoute(navigationState, auth.user.role) };
  // The existing login page owns its pending form, loading and recovery presentation.
  // Keep its Outlet mounted while confirmation is in progress.
  if (auth.status === "unauthenticated" || (destination === "login" && auth.status !== "inconsistent-identity")) {
    return { action: "outlet" };
  }
  return decideAuthGuard(auth, ROUTES[destination]);
}

export function decideRoleGuard(auth: AuthenticatedUserState, destination: RouteId, pathname: string): GuardDecision {
  if (auth.status === "authenticated" && (!canAccessRoute(destination, auth.user.role) || ROUTE_POLICIES[destination].access !== "role")) {
    return { action: "redirect", to: ROUTES.unauthorized };
  }
  return decideAuthGuard(auth, pathname);
}
