import { z } from "zod";
import { resetAccountApiState, runAccountCacheTransition } from "@/app/store/store";
import { accountCacheBoundary } from "@/shared/api/session/cache-boundary";
import { API_ERROR_MESSAGES, LOGIN_MESSAGES, SESSION_MESSAGES } from "@/shared/constants/messages";
import { confirmCurrentUser, finishUnauthenticated, getAuthLifecycleState } from "../session/auth-lifecycle";
import { browserAuthCoordination } from "@/shared/api/session/browser-auth-coordination";
import { authUserSchema } from "../schemas/auth-user-schema";
import { loginSchema, normalizeLoginIdentifier, type LoginValues } from "../schemas/login-schema";

type LoginResult = { success: true } | { success: false; message: string };
const loginResponseSchema = z.object({
  success: z.literal(true),
  statusCode: z.literal(200),
  message: z.string(),
  data: authUserSchema,
});

let inFlight = false;

export async function signIn(values: LoginValues): Promise<LoginResult> {
  if (inFlight) return { success: false, message: LOGIN_MESSAGES.unavailable };
  if (browserAuthCoordination && getAuthLifecycleState().status === "initializing") {
    return { success: false, message: LOGIN_MESSAGES.sessionChanged };
  }
  const parsed = loginSchema.safeParse(values);
  if (!parsed.success) return { success: false, message: LOGIN_MESSAGES.invalidCredentials };
  const identifier = normalizeLoginIdentifier(parsed.data.identifier);
  if (!identifier) return { success: false, message: LOGIN_MESSAGES.invalidCredentials };
  inFlight = true;
  let generation = -1;
  let loginAccepted = false;
  const ownsAttempt = () => accountCacheBoundary.currentGeneration() === generation;
  try {
    const transition = runAccountCacheTransition(async () => {
      const { sendAuthLogin } = await import("@/shared/api/clients/refresh-client");
      if (!ownsAttempt()) throw new Error(LOGIN_MESSAGES.sessionChanged);
      const response = await sendAuthLogin({ ...identifier, password: parsed.data.password });
      if (!ownsAttempt()) throw new Error(LOGIN_MESSAGES.sessionChanged);
      loginAccepted = response.status === 200;
      const envelope = loginResponseSchema.safeParse(response.data);
      if (!envelope.success || envelope.data.data.accountStatus !== "ACTIVE") {
        throw new Error(LOGIN_MESSAGES.identityFailed);
      }
      return envelope.data.data.id;
    }, "authenticated");
    generation = accountCacheBoundary.currentGeneration();
    const expectedId = await transition;
    if (!accountCacheBoundary.isCurrent(generation)) {
      return { success: false, message: LOGIN_MESSAGES.sessionChanged };
    }
    const confirmed = await confirmCurrentUser(generation, expectedId);
    if (!confirmed || !accountCacheBoundary.isCurrent(generation)) {
      if (ownsAttempt()) {
        resetAccountApiState();
        finishUnauthenticated();
      }
      return { success: false, message: LOGIN_MESSAGES.identityFailed };
    }
    return { success: true };
  } catch (cause) {
    if (!ownsAttempt()) return { success: false, message: loginAccepted ? LOGIN_MESSAGES.identityFailed : LOGIN_MESSAGES.sessionChanged };
    resetAccountApiState();
    finishUnauthenticated();
    if (loginAccepted) return { success: false, message: LOGIN_MESSAGES.identityFailed };
    const { normalizeApiError } = await import("@/shared/api/errors/api-error");
    const error = normalizeApiError(cause);
    const message = error.message === API_ERROR_MESSAGES.authCoordination ? SESSION_MESSAGES.coordinationFailed :
      error.errorCode === "ACCOUNT_BLOCKED" ? LOGIN_MESSAGES.blocked :
      error.statusCode === 401 ? LOGIN_MESSAGES.invalidCredentials :
      error.statusCode === 429 || error.errorCode === "RATE_LIMIT_EXCEEDED" ? LOGIN_MESSAGES.rateLimited :
      LOGIN_MESSAGES.unavailable;
    return { success: false, message };
  } finally {
    inFlight = false;
  }
}
