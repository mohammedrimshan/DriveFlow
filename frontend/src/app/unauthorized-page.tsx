import { useAuthenticatedUser } from "@/features/auth/hooks/use-authenticated-user";
import { ROLE_DASHBOARD_ROUTES } from "@/shared/config/route-authorization";
import { UnavailablePage } from "./unavailable-page";

export default function UnauthorizedPage() {
  const auth = useAuthenticatedUser();
  const action = auth.status === "authenticated" ? { to: ROLE_DASHBOARD_ROUTES[auth.user.role], label: "Back to Dashboard" } : undefined;
  return <UnavailablePage title="Access denied" message="Your account does not have permission to access this page." action={action} />;
}
