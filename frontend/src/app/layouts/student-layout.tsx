import { DashboardShell } from "./dashboard-shell";
import { DASHBOARD_NAVIGATION } from "./dashboard-navigation";

export default function StudentLayout() {
  return <DashboardShell navigation={DASHBOARD_NAVIGATION.STUDENT} />;
}
