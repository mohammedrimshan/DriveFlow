import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

process.env.VITE_API_BASE_URL = "http://api.example.invalid/api/v1";
const server = await createServer({ envDir: false, server: { middlewareMode: true, ws: false } });
const originalFetch = globalThis.fetch;
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const user = {
  id: "synthetic-student", email: null, phone: "+919876543210", role: "STUDENT",
  accountStatus: "ACTIVE", verificationStatus: "INCOMPLETE",
  isEmailVerified: false, isPhoneVerified: true, lastLoginAt: null,
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
};
const success = (data = user) => new Response(JSON.stringify({
  success: true, statusCode: 200, message: "OK", data,
}), { headers: { "content-type": "application/json" } });
const failure = (status, errorCode) => new Response(JSON.stringify({
  success: false, statusCode: status, message: "Synthetic private error", errorCode,
}), { status, headers: { "content-type": "application/json" } });
const calls = [];
let respond = () => success();
const mockFetch = async request => {
  const path = new URL(request.url).pathname;
  const data = request.method === "POST" ? await request.clone().json() : undefined;
  calls.push({ path, method: request.method, data });
  assert.equal(request.credentials, "include");
  assert.equal(request.headers.has("authorization"), false);
  return respond(path, request);
};
globalThis.fetch = mockFetch;
try {
  const { signIn } = await server.ssrLoadModule("/src/features/auth/services/login-service.ts");
  const { loginSchema, normalizeLoginIdentifier } = await server.ssrLoadModule("/src/features/auth/schemas/login-schema.ts");
  const { currentUserApi } = await server.ssrLoadModule("/src/features/auth/api/current-user-api.ts");
  const { store, runAccountCacheTransition, resetAccountApiState, resetRegistrationApiState } = await server.ssrLoadModule("/src/app/store/store.ts");
  const { authClient } = await server.ssrLoadModule("/src/shared/api/clients/auth-client.ts");
  const { registrationClient } = await server.ssrLoadModule("/src/shared/api/clients/registration-client.ts");
  const { registrationApi } = await server.ssrLoadModule("/src/shared/api/registration-api.ts");
  const { LOGIN_MESSAGES } = await server.ssrLoadModule("/src/shared/constants/messages.ts");
  authClient.defaults.env = { fetch: mockFetch };
  registrationClient.defaults.env = { fetch: mockFetch };
  const identify = () => currentUserApi.endpoints.currentUser.select(undefined)(store.getState());
  const credentials = { identifier: "student@example.invalid", password: "  synthetic-password  " };

  await test("Identifier validation and backend-compatible normalization", () => {
    assert.deepEqual(normalizeLoginIdentifier(" Student@Example.invalid "), { email: "student@example.invalid" });
    for (const phone of ["9876543210", "+91 98765-43210", "98765 43210"]) {
      assert.deepEqual(normalizeLoginIdentifier(phone), { phone: "+919876543210" });
      assert.equal(loginSchema.safeParse({ identifier: phone, password: "x" }).success, true);
    }
    for (const identifier of ["bad", "+919123", "09876543210", "98765\t43210", "98765--43210"]) {
      assert.equal(loginSchema.safeParse({ identifier, password: "x" }).success, false);
    }
    assert.equal(loginSchema.safeParse({ ...credentials, password: "é".repeat(37) }).success, false);
  });

  await test("Invalid identifiers are rejected before transport", async () => {
    const before = calls.length;
    assert.equal((await signIn({ ...credentials, identifier: "invalid" })).success, false);
    assert.equal(calls.length, before);
  });

  await test("Email and mobile payloads, untouched password, /me confirmation and password isolation", async () => {
    const states = [];
    const unsubscribe = store.subscribe(() => states.push(JSON.stringify(store.getState())));
    try {
      for (const identifier of [" Student@Example.invalid ", "+91 98765-43210"]) {
        calls.length = 0;
        respond = () => success();
        assert.deepEqual(await signIn({ ...credentials, identifier }), { success: true });
        assert.deepEqual(calls.map(call => call.path), ["/api/v1/auth/login", "/api/v1/auth/me"]);
        assert.deepEqual(calls[0].data, { ...normalizeLoginIdentifier(identifier), password: credentials.password });
        assert.equal(identify().data.id, user.id);
        assert.equal(identify().data.verificationStatus, "INCOMPLETE");
      }
      assert.ok(states.every(state => !state.includes("synthetic-password")));
      assert.deepEqual(identify().originalArgs, { expectedId: user.id });
    } finally { unsubscribe(); }
  });

  await test("All backend roles and verification states are accepted when active", async () => {
    for (const role of ["STAFF", "SUPER_ADMIN", "STUDENT"]) {
      respond = () => success({ ...user, role, verificationStatus: "APPROVED" });
      assert.equal((await signIn(credentials)).success, true);
      assert.equal(identify().data.role, role);
    }
  });

  await test("Concurrent submission sends only one credential request", async () => {
    const entered = deferred(), release = deferred();
    respond = async path => {
      if (path.endsWith("/login")) { entered.resolve(); await release.promise; }
      return success();
    };
    calls.length = 0;
    const first = signIn(credentials);
    await entered.promise;
    assert.equal((await signIn(credentials)).success, false);
    release.resolve();
    assert.equal((await first).success, true);
    assert.equal(calls.filter(call => call.path.endsWith("/login")).length, 1);
  });

  await test("Invalid credentials, blocked account, rate limit, server and network errors clear account identity", async () => {
    for (const [status, code, message] of [
      [401, "AUTHENTICATION_ERROR", LOGIN_MESSAGES.invalidCredentials],
      [403, "ACCOUNT_BLOCKED", LOGIN_MESSAGES.blocked],
      [429, "RATE_LIMIT_EXCEEDED", LOGIN_MESSAGES.rateLimited],
      [503, "INTERNAL_SERVER_ERROR", LOGIN_MESSAGES.unavailable],
    ]) {
      calls.length = 0;
      respond = () => failure(status, code);
      assert.deepEqual(await signIn(credentials), { success: false, message });
      assert.equal(identify().data, undefined);
      assert.equal(calls.length, 1);
    }
    respond = () => { throw new TypeError("fetch failed"); };
    assert.deepEqual(await signIn(credentials), { success: false, message: LOGIN_MESSAGES.unavailable });
    assert.equal(identify().data, undefined);
  });

  await test("Malformed, blocked or mismatched /me identity and retrieval failure cannot confirm sign-in", async () => {
    for (const result of [
      () => success({ ...user, role: "UNKNOWN" }),
      () => success({ ...user, id: "different-account" }),
      () => success({ ...user, accountStatus: "BLOCKED" }),
      () => failure(503, "INTERNAL_SERVER_ERROR"),
    ]) {
      respond = path => path.endsWith("/login") ? success() : result();
      assert.deepEqual(await signIn(credentials), { success: false, message: LOGIN_MESSAGES.identityFailed });
      assert.equal(identify().data, undefined);
    }
  });

  await test("Superseded login response cannot initiate identity retrieval or affect replacement cache", async () => {
    const entered = deferred(), release = deferred();
    calls.length = 0;
    respond = async path => {
      if (path.endsWith("/login")) { entered.resolve(); await release.promise; }
      return success();
    };
    const pending = signIn(credentials);
    await entered.promise;
    const replacement = runAccountCacheTransition(async () => {}, "authenticated");
    release.resolve();
    assert.equal((await pending).success, false);
    await replacement;
    assert.equal(calls.filter(call => call.path.endsWith("/me")).length, 0);
    assert.equal(identify().data, undefined);
  });

  await test("Obsolete /me success cannot restore cleared identity", async () => {
    const entered = deferred(), release = deferred();
    respond = async path => {
      if (path.endsWith("/me")) { entered.resolve(); await release.promise; }
      return success();
    };
    const pending = signIn(credentials);
    await entered.promise;
    await runAccountCacheTransition(async () => {}, "authenticated");
    release.resolve();
    assert.equal((await pending).success, false);
    assert.equal(identify().data, undefined);
  });

  await test("Account transitions preserve independent registration cache", async () => {
    const draftApi = registrationApi.injectEndpoints({ endpoints: build => ({
      testDraft: build.query({ query: () => ({ url: "/probe/draft" }) }),
    }) });
    respond = path => path.endsWith("/probe/draft") ? success({ revision: 5 }) : success();
    const draft = store.dispatch(draftApi.endpoints.testDraft.initiate());
    await draft.unwrap();
    const before = draftApi.endpoints.testDraft.select()(store.getState()).data;
    assert.equal((await signIn(credentials)).success, true);
    assert.deepEqual(draftApi.endpoints.testDraft.select()(store.getState()).data, before);
    draft.unsubscribe();
  });
  resetAccountApiState();
  resetRegistrationApiState();
} finally {
  globalThis.fetch = originalFetch;
  await server.close();
}
