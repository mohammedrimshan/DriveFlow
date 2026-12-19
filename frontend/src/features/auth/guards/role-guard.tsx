import { useLocation } from "react-router";
import type { RouteId } from "@/shared/constants/routes";
import { useAuthenticatedUser } from "../hooks/use-authenticated-user";
import { decideRoleGuard } from "./guard-decisions";
import { GuardView } from "./guard-view";

export function RoleGuard({ destination }: { destination: RouteId }) {
  const auth = useAuthenticatedUser();
  const { pathname } = useLocation();
  return <GuardView decision={decideRoleGuard(auth, destination, pathname)} />;
}
