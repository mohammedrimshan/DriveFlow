import { LayoutDashboard, type LucideIcon } from "lucide-react";
import type { UserRole } from "@/shared/constants/account-values";
import { ROLE_DASHBOARD_ROUTES } from "@/shared/config/route-authorization";
import type { RoutePath } from "@/shared/constants/routes";

export interface DashboardNavigation {
  role: UserRole;
  title: string;
  roleLabel: string;
  links: readonly { to: RoutePath; label: string; icon: LucideIcon }[];
}

export const DASHBOARD_NAVIGATION = {
  STUDENT: {
    role: "STUDENT", title: "Student dashboard", roleLabel: "Student",
    links: [{ to: ROLE_DASHBOARD_ROUTES.STUDENT, label: "Dashboard", icon: LayoutDashboard }],
  },
  STAFF: {
    role: "STAFF", title: "Staff dashboard", roleLabel: "Staff",
    links: [{ to: ROLE_DASHBOARD_ROUTES.STAFF, label: "Dashboard", icon: LayoutDashboard }],
  },
  SUPER_ADMIN: {
    role: "SUPER_ADMIN", title: "Super Admin dashboard", roleLabel: "Super Admin",
    links: [{ to: ROLE_DASHBOARD_ROUTES.SUPER_ADMIN, label: "Dashboard", icon: LayoutDashboard }],
  },
} as const satisfies Record<UserRole, DashboardNavigation>;
