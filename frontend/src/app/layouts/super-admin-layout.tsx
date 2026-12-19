import { DashboardShell } from "./dashboard-shell";
import { DASHBOARD_NAVIGATION } from "./dashboard-navigation";

export default function SuperAdminLayout() {
  return <DashboardShell navigation={DASHBOARD_NAVIGATION.SUPER_ADMIN} />;
}
