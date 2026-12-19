import { ROUTES } from "@/shared/constants/routes";
import { ROLE_DASHBOARD_ROUTES } from "@/shared/config/route-authorization";
import { AUTH_NAVIGATION_MESSAGES } from "@/shared/constants/messages";
import { useAuthenticatedUser } from "./use-authenticated-user";

export function useAccountNavigationLink() {
  const auth = useAuthenticatedUser();
  return auth.status === "authenticated"
    ? { to: ROLE_DASHBOARD_ROUTES[auth.user.role], label: AUTH_NAVIGATION_MESSAGES.dashboard }
    : { to: ROUTES.login, label: AUTH_NAVIGATION_MESSAGES.signIn };
}
