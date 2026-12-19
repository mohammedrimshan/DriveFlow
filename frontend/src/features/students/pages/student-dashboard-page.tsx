import { DashboardOverview } from "@/app/layouts/dashboard-overview";
import { DASHBOARD_NAVIGATION } from "@/app/layouts/dashboard-navigation";

export default function StudentDashboardPage() {
  return <DashboardOverview navigation={DASHBOARD_NAVIGATION.STUDENT} />;
}
