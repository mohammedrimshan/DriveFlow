import type { UserRole } from "@/shared/constants/account-values";
import { ROUTES, type RouteId } from "@/shared/constants/routes";

type DashboardPath = typeof ROUTES.studentDashboard | typeof ROUTES.staffDashboard | typeof ROUTES.superAdminDashboard;

export const ROLE_DASHBOARD_ROUTES = {
  STUDENT: ROUTES.studentDashboard,
  STAFF: ROUTES.staffDashboard,
  SUPER_ADMIN: ROUTES.superAdminDashboard,
} as const satisfies Record<UserRole, DashboardPath>;

type RoutePolicy =
  | { readonly access: "public" | "guest-only" }
  | { readonly access: "role"; readonly allowedRoles: readonly UserRole[]; readonly restorable: boolean };

export const ROUTE_POLICIES: Readonly<Record<RouteId, RoutePolicy>> = {
  home: { access: "public" },
  login: { access: "guest-only" },
  register: { access: "public" },
  forgotPassword: { access: "guest-only" },
  student: { access: "role", allowedRoles: ["STUDENT"], restorable: false },
  studentDashboard: { access: "role", allowedRoles: ["STUDENT"], restorable: true },
  staff: { access: "role", allowedRoles: ["STAFF"], restorable: false },
  staffDashboard: { access: "role", allowedRoles: ["STAFF"], restorable: true },
  superAdmin: { access: "role", allowedRoles: ["SUPER_ADMIN"], restorable: false },
  superAdminDashboard: { access: "role", allowedRoles: ["SUPER_ADMIN"], restorable: true },
  unauthorized: { access: "public" },
};

export function isRouteId(value: unknown): value is RouteId {
  return typeof value === "string" && Object.hasOwn(ROUTE_POLICIES, value);
}

// Pass null only for a confirmed anonymous visitor. Guards own lifecycle and account checks.
export function canAccessRoute(destination: unknown, role: UserRole | null): boolean {
  if (!isRouteId(destination)) return false;
  const policy = ROUTE_POLICIES[destination];
  if (policy.access === "role") return role !== null && policy.allowedRoles.includes(role);
  return policy.access === "public" || role === null;
}
