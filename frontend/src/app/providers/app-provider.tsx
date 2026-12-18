import type { PropsWithChildren } from "react";
import { ReduxProvider } from "./redux-provider";

export function AppProvider({ children }: PropsWithChildren) {
  return <ReduxProvider>{children}</ReduxProvider>;
}
