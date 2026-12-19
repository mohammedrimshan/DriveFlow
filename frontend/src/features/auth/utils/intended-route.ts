import type { UserRole } from "@/shared/constants/account-values";
import { ROUTES, type RouteId, type RoutePath } from "@/shared/constants/routes";
import { canAccessRoute, isRouteId, ROLE_DASHBOARD_ROUTES, ROUTE_POLICIES } from "@/shared/config/route-authorization";

export function validateIntendedRoute(navigationState: unknown, role: UserRole): RoutePath | undefined {
  if (navigationState === null || typeof navigationState !== "object") return undefined;
  let destination: unknown;
  try {
    if (Array.isArray(navigationState)) return undefined;
    const prototype = Object.getPrototypeOf(navigationState);
    if (prototype !== Object.prototype && prototype !== null) return undefined;
    if (Reflect.ownKeys(navigationState).length !== 1) return undefined;
    // Router state is untrusted. Read only an own data property containing a registered identifier.
    destination = Object.getOwnPropertyDescriptor(navigationState, "intendedDestination")?.value;
  } catch { return undefined; }
  if (!isRouteId(destination) || !canAccessRoute(destination, role)) return undefined;
  const policy = ROUTE_POLICIES[destination];
  if (policy.access !== "role" || !policy.restorable) return undefined;
  return ROUTES[destination];
}

export function resolveIntendedRoute(navigationState: unknown, role: UserRole): RoutePath {
  return validateIntendedRoute(navigationState, role) ?? ROLE_DASHBOARD_ROUTES[role];
}

export function captureIntendedRoute(pathname: string): { intendedDestination: RouteId } | undefined {
  for (const destination of Object.keys(ROUTES)) {
    if (!isRouteId(destination) || ROUTES[destination] !== pathname) continue;
    const policy = ROUTE_POLICIES[destination];
    if (policy.access === "role" && policy.restorable) return { intendedDestination: destination };
  }
  return undefined;
}
