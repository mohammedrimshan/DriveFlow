import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

process.env.VITE_API_BASE_URL = "http://api.example.invalid/api/v1";
const originalFetch = globalThis.fetch;
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const user = {
  id: "synthetic-session", email: null, phone: "+919876543210", role: "STUDENT",
  accountStatus: "ACTIVE", verificationStatus: "INCOMPLETE", isEmailVerified: false,
  isPhoneVerified: true, lastLoginAt: null, createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};
const success = (data = user) => new Response(JSON.stringify({
  success: true, statusCode: 200, message: "OK", data,
}), { headers: { "content-type": "application/json" } });
const failure = (status, errorCode) => new Response(JSON.stringify({
  success: false, statusCode: status, message: "Synthetic error", errorCode,
}), { status, headers: { "content-type": "application/json" } });

let respond = () => success();
const calls = [];
const mockFetch = request => {
  assert.equal(request.credentials, "include");
  const path = new URL(request.url).pathname;
  calls.push(path);
  return Promise.resolve(respond(path));
};
globalThis.fetch = mockFetch;

async function runtime() {
  const server = await createServer({ envDir: false, server: { middlewareMode: true, ws: false } });
  const lifecycle = await server.ssrLoadModule("/src/features/auth/session/auth-lifecycle.ts");
  const { signOut } = await server.ssrLoadModule("/src/features/auth/services/logout-service.ts");
  const { signIn } = await server.ssrLoadModule("/src/features/auth/services/login-service.ts");
  const { currentUserApi } = await server.ssrLoadModule("/src/features/auth/api/current-user-api.ts");
  const { authClient } = await server.ssrLoadModule("/src/shared/api/clients/auth-client.ts");
  const { registrationClient } = await server.ssrLoadModule("/src/shared/api/clients/registration-client.ts");
  const { registrationApi } = await server.ssrLoadModule("/src/shared/api/registration-api.ts");
  const { baseApi } = await server.ssrLoadModule("/src/shared/api/base-api.ts");
  const { store, resetAccountApiState, resetRegistrationApiState } = await server.ssrLoadModule("/src/app/store/store.ts");
  authClient.defaults.env = { fetch: mockFetch };
  registrationClient.defaults.env = { fetch: mockFetch };
  const state = lifecycle.getAuthLifecycleState;
  const identity = () => currentUserApi.endpoints.currentUser.select(undefined)(store.getState());
  const close = async () => {
    resetAccountApiState();
    resetRegistrationApiState();
    await server.close();
  };
  return { ...lifecycle, state, identity, signIn, signOut, authClient, registrationApi, baseApi, store, close };
}

const credentials = { identifier: "student@example.invalid", password: "synthetic-only" };
try {
  const r = await runtime();
  try {
    await test("Initialization deduplicates StrictMode-style repeated calls and restores via refresh", async () => {
      calls.length = 0;
      const gate = deferred();
      const entered = deferred();
      let rotated = false;
      respond = async path => {
        if (path.endsWith("/refresh")) {
          entered.resolve();
          await gate.promise;
          rotated = true;
          return success();
        }
        if (path.endsWith("/me") && !rotated) return failure(401, "ACCESS_TOKEN_EXPIRED");
        return success();
      };
      const first = r.initializeAuthentication();
      const second = r.initializeAuthentication();
      assert.equal(first, second);
      await entered.promise;
      assert.equal(r.state().status, "initializing");
      gate.resolve();
      await Promise.all([first, second]);
      assert.deepEqual(calls.map(path => path.split("/").at(-1)), ["me", "refresh", "me"]);
      assert.equal(r.state().status, "authenticated");
      assert.equal(r.identity().data.id, user.id);
      await r.initializeAuthentication();
      assert.equal(calls.length, 3);
    });

    await test("Restored identity keeps an active subscription beyond cache retention", async t => {
      const subscriptions = r.store.dispatch(r.baseApi.util.getMiddlewareState());
      assert.equal(subscriptions.getSubscriptionCount("currentUser"), 1);
      t.mock.timers.enable({ apis: ["setTimeout"] });
      try {
        t.mock.timers.tick(61000);
        assert.equal(r.identity().data.id, user.id);
        assert.equal(r.state().status, "authenticated");
      } finally {
        t.mock.timers.reset();
      }
    });

    await test("Logout waits for shared refresh rotation, rejects stale replay and preserves draft cache", async () => {
      const draft = r.registrationApi.injectEndpoints({ endpoints: build => ({
        probeDraft: build.query({ query: () => ({ url: "/probe/draft" }) }),
      }) });
      respond = () => success({ revision: 5 });
      const draftQuery = r.store.dispatch(draft.endpoints.probeDraft.initiate());
      await draftQuery.unwrap();
      const original = draft.endpoints.probeDraft.select()(r.store.getState()).data;
      const refreshEntered = deferred(), releaseRefresh = deferred();
      let rotation = 0;
      calls.length = 0;
      respond = async path => {
        if (path.endsWith("/refresh")) {
          refreshEntered.resolve();
          await releaseRefresh.promise;
          rotation++;
          return success();
        }
        if (path.endsWith("/logout")) {
          assert.equal(rotation, 1);
          return success(null);
        }
        return failure(401, "ACCESS_TOKEN_EXPIRED");
      };
      const protectedRequests = [
        r.authClient.get("/auth/me", { authReplay: "protected-read" }),
        r.authClient.get("/auth/me", { authReplay: "protected-read" }),
      ];
      const stale = Promise.allSettled(protectedRequests);
      await refreshEntered.promise;
      const first = r.signOut();
      const duplicate = r.signOut();
      assert.equal(first, duplicate);
      assert.equal(r.state().status, "initializing");
      assert.equal(r.identity().data, undefined);
      assert.equal(calls.some(path => path.endsWith("/logout")), false);
      releaseRefresh.resolve();
      assert.equal(await first, true);
      const results = await stale;
      assert.ok(results.every(result => result.status === "rejected"));
      assert.equal(calls.filter(path => path.endsWith("/refresh")).length, 1);
      assert.equal(calls.filter(path => path.endsWith("/logout")).length, 1);
      assert.equal(r.state().status, "unauthenticated");
      assert.deepEqual(draft.endpoints.probeDraft.select()(r.store.getState()).data, original);
      await r.initializeAuthentication();
      assert.equal(r.identity().data, undefined);
      draftQuery.unsubscribe();
    });

    await test("Failed logout stays blocked and can be retried without false confirmation", async () => {
      respond = () => success();
      assert.equal((await r.signIn(credentials)).success, true);
      for (const fail of [
        () => failure(503, "INTERNAL_SERVER_ERROR"),
        () => { throw new TypeError("fetch failed"); },
        () => new Response("bad"),
      ]) {
        respond = fail;
        assert.equal(await r.signOut(), false);
        assert.equal(r.state().status, "recoverable-failure");
        assert.equal(r.state().operation, "logout");
        assert.equal(r.identity().data, undefined);
      }
      respond = () => success(null);
      assert.equal(await r.signOut(), true);
      assert.equal(r.state().status, "unauthenticated");
    });

    await test("Login retains the identity query and confirmed expiration clears it", async () => {
      respond = () => success();
      assert.equal((await r.signIn(credentials)).success, true);
      const subscriptions = r.store.dispatch(r.baseApi.util.getMiddlewareState());
      assert.equal(subscriptions.getSubscriptionCount("currentUser"), 1);
      respond = () => failure(401, "SESSION_REVOKED");
      await assert.rejects(r.authClient.get("/auth/me", { authReplay: "protected-read" }));
      assert.equal(r.state().status, "unauthenticated");
      assert.equal(r.identity().data, undefined);
    });
  } finally { await r.close(); }

  const anonymous = await runtime();
  try {
    await test("Anonymous restore attempts refresh once and then becomes unauthenticated", async () => {
      calls.length = 0;
      respond = () => failure(401, "AUTHENTICATION_ERROR");
      await anonymous.initializeAuthentication();
      assert.equal(anonymous.state().status, "unauthenticated");
      assert.equal(anonymous.identity().data, undefined);
      assert.deepEqual(calls.map(path => path.split("/").at(-1)), ["me", "refresh"]);
    });
  } finally { await anonymous.close(); }

  const recoverable = await runtime();
  try {
    await test("Temporary restoration failures remain recoverable and retry succeeds", async () => {
      for (const fail of [
        () => failure(429, "RATE_LIMIT_EXCEEDED"),
        () => failure(503, "INTERNAL_SERVER_ERROR"),
        () => new Response("Unrecognized auth response", { status: 401 }),
        () => { throw new TypeError("fetch failed"); },
      ]) {
        respond = fail;
        if (recoverable.state().status === "initializing") await recoverable.initializeAuthentication();
        else await recoverable.retryAuthentication();
        assert.equal(recoverable.state().status, "recoverable-failure");
        assert.equal(recoverable.state().operation, "restore");
      }
      respond = () => success();
      await recoverable.retryAuthentication();
      assert.equal(recoverable.state().status, "authenticated");
      assert.equal(recoverable.identity().data.id, user.id);
    });
  } finally { await recoverable.close(); }
} finally {
  globalThis.fetch = originalFetch;
}
