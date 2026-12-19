import { configureStore } from "@reduxjs/toolkit";
import { rootReducer } from "./root-reducer";
import { baseApi } from "@/shared/api/base-api";
import { registrationApi } from "@/shared/api/registration-api";
import { accountCacheBoundary, registrationCacheBoundary } from "@/shared/api/session/cache-boundary";
import { runAuthSessionTransition, subscribeToAuthTransitions } from "@/shared/api/session/auth-session";
import { subscribeToSessionEvents } from "@/shared/api/session/session-events";

export const store = configureStore({
  reducer: rootReducer,
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(baseApi.middleware, registrationApi.middleware),
  devTools: import.meta.env.DEV,
});

export type AppStore = typeof store;
export type AppDispatch = AppStore["dispatch"];

let latestAccountGeneration = 0;

export function resetAccountApiState(): void {
  const generation = accountCacheBoundary.invalidate();
  latestAccountGeneration = generation;
  for (const operation of store.dispatch(baseApi.util.getRunningQueriesThunk())) operation.abort();
  for (const operation of store.dispatch(baseApi.util.getRunningMutationsThunk())) operation.abort();
  store.dispatch(baseApi.util.resetApiState());
}

export function resetRegistrationApiState(): number {
  const generation = registrationCacheBoundary.invalidate();
  for (const operation of store.dispatch(registrationApi.util.getRunningQueriesThunk())) operation.abort();
  for (const operation of store.dispatch(registrationApi.util.getRunningMutationsThunk())) operation.abort();
  store.dispatch(registrationApi.util.resetApiState());
  return generation;
}

export async function runAccountCacheTransition<T>(
  changeSession: () => Promise<T>,
  outcome: "authenticated" | "anonymous",
): Promise<T> {
  const transition = runAuthSessionTransition(changeSession, outcome === "anonymous" ? "logout" : "login");
  const generation = latestAccountGeneration;
  const result = await transition;
  if (outcome === "authenticated") accountCacheBoundary.reopen(generation);
  return result;
}

let registrationTail = Promise.resolve();

export async function runRegistrationCacheTransition<T>(
  changeDraft: () => Promise<T>,
  outcome: "active-draft" | "no-draft",
): Promise<T> {
  const generation = resetRegistrationApiState();
  const transition = registrationTail.then(changeDraft);
  registrationTail = transition.then(() => undefined, () => undefined);
  const result = await transition;
  if (outcome === "active-draft") registrationCacheBoundary.reopen(generation);
  return result;
}

const unsubscribe = subscribeToSessionEvents(() => { resetAccountApiState(); });
const unsubscribeTransition = subscribeToAuthTransitions(resetAccountApiState);
if (import.meta.hot) import.meta.hot.dispose(() => {
  unsubscribe();
  unsubscribeTransition();
});
