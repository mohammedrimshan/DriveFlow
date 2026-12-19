import { DashboardOverview } from "@/app/layouts/dashboard-overview";
import { DASHBOARD_NAVIGATION } from "@/app/layouts/dashboard-navigation";

export default function AdminDashboardPage() {
  return <DashboardOverview navigation={DASHBOARD_NAVIGATION.SUPER_ADMIN} />;
}
