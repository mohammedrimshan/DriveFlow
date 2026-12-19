import { useLocation } from "react-router";
import { useAuthenticatedUser } from "../hooks/use-authenticated-user";
import { decideGuestGuard } from "./guard-decisions";
import { GuardView } from "./guard-view";

export function GuestOnlyGuard({ destination }: { destination: "login" | "forgotPassword" }) {
  const auth = useAuthenticatedUser();
  const { state } = useLocation();
  return <GuardView decision={decideGuestGuard(auth, destination, state)} />;
}
