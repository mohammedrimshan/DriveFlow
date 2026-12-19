import { z } from "zod";
import { runAccountCacheTransition } from "@/app/store/store";
import { accountCacheBoundary } from "@/shared/api/session/cache-boundary";
import { finishUnauthenticated, getAuthLifecycleState, reportLogoutFailure } from "../session/auth-lifecycle";
import { browserAuthCoordination } from "@/shared/api/session/browser-auth-coordination";

const logoutResponse = z.object({
  success: z.literal(true),
  statusCode: z.literal(200),
  message: z.string(),
});

let pending: Promise<boolean> | undefined;

export function signOut(): Promise<boolean> {
  if (pending) return pending;
  if (browserAuthCoordination) {
    const lifecycle = getAuthLifecycleState();
    // A button from an obsolete account may still be rendered while React processes an external transition.
    if (lifecycle.status !== "authenticated" &&
        !(lifecycle.status === "recoverable-failure" && lifecycle.operation === "logout")) return Promise.resolve(false);
  }
  let generation = -1;
  const ownsAttempt = () => accountCacheBoundary.currentGeneration() === generation;
  const transition = runAccountCacheTransition(async () => {
    const { sendAuthLogout } = await import("@/shared/api/clients/refresh-client");
    if (!ownsAttempt()) return false;
    const response = await sendAuthLogout();
    return response.status === 200 && logoutResponse.safeParse(response.data).success;
  }, "anonymous");
  generation = accountCacheBoundary.currentGeneration();
  pending = transition.then((confirmed) => {
    if (!ownsAttempt()) return false;
    if (confirmed) finishUnauthenticated("logout");
    else reportLogoutFailure();
    return confirmed;
  }, () => {
    if (ownsAttempt()) reportLogoutFailure();
    return false;
  }).finally(() => { pending = undefined; });
  return pending;
}
