import { useEffect, type PropsWithChildren } from "react";
import { ReduxProvider } from "./redux-provider";

export function AppProvider({ children }: PropsWithChildren) {
  useEffect(() => {
    void import("@/features/auth/session/auth-lifecycle").then(({ initializeAuthentication }) => initializeAuthentication());
  }, []);
  return <ReduxProvider>{children}</ReduxProvider>;
}
