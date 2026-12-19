import { DashboardOverview } from "@/app/layouts/dashboard-overview";
import { DASHBOARD_NAVIGATION } from "@/app/layouts/dashboard-navigation";

export default function StaffDashboardPage() {
  return <DashboardOverview navigation={DASHBOARD_NAVIGATION.STAFF} />;
}
