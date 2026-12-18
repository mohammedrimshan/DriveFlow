import axios from "axios";
import { installAuthInterceptor } from "@/shared/api/interceptors/auth-interceptor";
import { authSession } from "@/shared/api/session/auth-session";
import { apiClientConfig } from "@/shared/config/api-config";
export { runAuthSessionTransition, subscribeToAuthTransitions } from "@/shared/api/session/auth-session";

export const authClient = axios.create(apiClientConfig);
const uninstall = installAuthInterceptor(authClient, authSession);

if (import.meta.hot) import.meta.hot.dispose(uninstall);
