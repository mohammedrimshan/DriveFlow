import { useLocation } from "react-router";
import { useAuthenticatedUser } from "../hooks/use-authenticated-user";
import { decideAuthGuard } from "./guard-decisions";
import { GuardView } from "./guard-view";

export function AuthGuard() {
  const auth = useAuthenticatedUser();
  const { pathname } = useLocation();
  return <GuardView decision={decideAuthGuard(auth, pathname)} />;
}
