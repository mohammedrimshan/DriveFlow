import { Navigate, Outlet } from "react-router";
import { Button } from "@/shared/components/brand/vahan-button";
import { SESSION_MESSAGES } from "@/shared/constants/messages";
import { acknowledgeInterruptedSignIn, retryAuthentication } from "../session/auth-lifecycle";
import { signOut } from "../services/logout-service";
import type { GuardDecision } from "./guard-decisions";

const recoveryActions = {
  restore: { label: SESSION_MESSAGES.retryRestore, run: retryAuthentication },
  logout: { label: SESSION_MESSAGES.retryLogout, run: signOut },
  "sign-in": { label: SESSION_MESSAGES.retrySignIn, run: acknowledgeInterruptedSignIn },
} as const;

export function GuardView({ decision }: { decision: GuardDecision }) {
  switch (decision.action) {
    case "outlet": return <Outlet key={decision.generation} />;
    case "redirect": return <Navigate to={decision.to} state={decision.state ?? null} replace />;
    case "loading": return (
      <main className="grid min-h-svh place-items-center px-5 text-muted-foreground" aria-busy="true">
        <p role="status">{decision.operation === "transition" ? SESSION_MESSAGES.transitioning : SESSION_MESSAGES.initializing}</p>
      </main>
    );
    case "recovery": {
      const action = recoveryActions[decision.operation];
      return (
        <main className="mx-auto flex min-h-svh max-w-xl flex-col items-start justify-center gap-5 p-6">
          <p role="alert">{decision.message}</p>
          <Button type="button" onClick={() => { void action.run(); }}>{action.label}</Button>
        </main>
      );
    }
  }
}
