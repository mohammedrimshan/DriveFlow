import { DashboardShell } from "./dashboard-shell";
import { DASHBOARD_NAVIGATION } from "./dashboard-navigation";

export default function StaffLayout() {
  return <DashboardShell navigation={DASHBOARD_NAVIGATION.STAFF} />;
}
