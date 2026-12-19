import { lazy } from "react";
import { Navigate, Route, Routes } from "react-router";
import { ROUTES } from "@/shared/constants/routes";
import { ROLE_DASHBOARD_ROUTES } from "@/shared/config/route-authorization";
import { UnavailablePage } from "../unavailable-page";

const LandingPage = lazy(() => import("@/features/landing/pages/landing-page"));
const LoginPage = lazy(() => import("@/features/auth/pages/login-page"));
const AuthGuard = lazy(() => import("@/features/auth/guards/auth-guard").then(({ AuthGuard }) => ({ default: AuthGuard })));
const GuestOnlyGuard = lazy(() => import("@/features/auth/guards/guest-only-guard").then(({ GuestOnlyGuard }) => ({ default: GuestOnlyGuard })));
const RoleGuard = lazy(() => import("@/features/auth/guards/role-guard").then(({ RoleGuard }) => ({ default: RoleGuard })));
const StudentLayout = lazy(() => import("../layouts/student-layout"));
const StaffLayout = lazy(() => import("../layouts/staff-layout"));
const SuperAdminLayout = lazy(() => import("../layouts/super-admin-layout"));
const StudentDashboardPage = lazy(() => import("@/features/students/pages/student-dashboard-page"));
const StaffDashboardPage = lazy(() => import("@/features/staff/pages/staff-dashboard-page"));
const AdminDashboardPage = lazy(() => import("@/features/admin/pages/admin-dashboard-page"));
const UnauthorizedPage = lazy(() => import("../unauthorized-page"));

function NotFoundPage() {
  return <UnavailablePage title="Page not found" message="This page could not be found." />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path={ROUTES.home} element={<LandingPage />} />
      <Route path={ROUTES.login} element={<GuestOnlyGuard destination="login" />}>
        <Route index element={<LoginPage />} />
      </Route>
      <Route path={ROUTES.register} element={<UnavailablePage title="Student registration" message="Online registration is not available yet." />} />
      <Route path={ROUTES.forgotPassword} element={<GuestOnlyGuard destination="forgotPassword" />}>
        <Route index element={<UnavailablePage title="Password recovery" message="Online password recovery is not available yet." />} />
      </Route>
      <Route path={ROUTES.unauthorized} element={<UnauthorizedPage />} />

      <Route element={<AuthGuard />}>
        <Route path={ROUTES.student} element={<RoleGuard destination="student" />}>
          <Route element={<StudentLayout />}>
            <Route index element={<Navigate to={ROLE_DASHBOARD_ROUTES.STUDENT} replace />} />
            <Route path={ROUTES.studentDashboard} element={<StudentDashboardPage />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        <Route path={ROUTES.staff} element={<RoleGuard destination="staff" />}>
          <Route element={<StaffLayout />}>
            <Route index element={<Navigate to={ROLE_DASHBOARD_ROUTES.STAFF} replace />} />
            <Route path={ROUTES.staffDashboard} element={<StaffDashboardPage />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        <Route path={ROUTES.superAdmin} element={<RoleGuard destination="superAdmin" />}>
          <Route element={<SuperAdminLayout />}>
            <Route index element={<Navigate to={ROLE_DASHBOARD_ROUTES.SUPER_ADMIN} replace />} />
            <Route path={ROUTES.superAdminDashboard} element={<AdminDashboardPage />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
