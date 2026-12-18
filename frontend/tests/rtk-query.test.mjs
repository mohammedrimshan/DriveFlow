import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

process.env.VITE_API_BASE_URL = "http://api.example.invalid/api/v1";
const server = await createServer({ envDir: false, server: { middlewareMode: true, ws: false } });
const originalFetch = globalThis.fetch;
const calls = [];
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const envelope = (data, status = 200) => new Response(JSON.stringify({
  success: true, statusCode: status, message: "OK", ...(data !== undefined && { data }),
}), { status, headers: { "content-type": "application/json" } });
const failure = (status, errorCode, errors) => new Response(JSON.stringify({
  success: false, statusCode: status, message: "Synthetic error", errorCode, ...(errors && { errors }),
}), { status, headers: { "content-type": "application/json" } });
let respond = request => envelope({ path: new URL(request.url).pathname });
const mockFetch = async request => {
  calls.push(request);
  return respond(request);
};
globalThis.fetch = mockFetch;
const warnings = [];
const originalError = console.error;
console.error = (...args) => warnings.push(args.map(String).join(" "));
try {
  const { baseApi } = await server.ssrLoadModule("/src/shared/api/base-api.ts");
  const { registrationApi } = await server.ssrLoadModule("/src/shared/api/registration-api.ts");
  const { authClient } = await server.ssrLoadModule("/src/shared/api/clients/auth-client.ts");
  const { registrationClient } = await server.ssrLoadModule("/src/shared/api/clients/registration-client.ts");
  const { store, resetAccountApiState, resetRegistrationApiState, runAccountCacheTransition, runRegistrationCacheTransition } =
    await server.ssrLoadModule("/src/app/store/store.ts");
  const hooks = await server.ssrLoadModule("/src/app/store/hooks.ts");
  const { axiosBaseQuery } = await server.ssrLoadModule("/src/shared/api/axios-base-query.ts");
  const { createCacheBoundary } = await server.ssrLoadModule("/src/shared/api/session/cache-boundary.ts");
  const clientCalls = [];
  authClient.defaults.env = { fetch: request => { clientCalls.push("account"); return mockFetch(request); } };
  registrationClient.defaults.env = { fetch: request => { clientCalls.push("registration"); return mockFetch(request); } };
  const account = baseApi.injectEndpoints({ endpoints: build => ({
    readProbe: build.query({ query: id => ({ url: "/probe/account/" + id, authReplay: "protected-read" }), providesTags: ["CurrentUser"] }),
    mutateProbe: build.mutation({ query: id => ({ url: "/probe/account/" + id, method: "POST" }) }),
  }) });
  const registration = registrationApi.injectEndpoints({ endpoints: build => ({
    readProbe: build.query({ query: id => ({ url: "/probe/registration/" + id }), providesTags: ["RegistrationDraft"] }),
  }) });
  const readAccount = id => store.dispatch(account.endpoints.readProbe.initiate(id));
  const readDraft = id => store.dispatch(registration.endpoints.readProbe.initiate(id));
  const accountState = id => account.endpoints.readProbe.select(id)(store.getState());
  const draftState = id => registration.endpoints.readProbe.select(id)(store.getState());
  const openAccount = () => runAccountCacheTransition(async () => {}, "authenticated");
  const openDraft = () => runRegistrationCacheTransition(async () => {}, "active-draft");

  await test("Reducers, middleware, typed hook exports and injected hooks initialize", async () => {
    assert.ok(store.getState().baseApi);
    assert.ok(store.getState().registrationApi);
    assert.equal(typeof hooks.useAppDispatch, "function");
    assert.equal(typeof hooks.useAppSelector, "function");
    assert.equal(typeof hooks.useAppStore, "function");
    assert.equal(typeof account.useReadProbeQuery, "function");
    assert.equal(typeof registration.useReadProbeQuery, "function");
    await readAccount("init").unwrap();
    await readDraft("init").unwrap();
    assert.equal(store.getState().baseApi.config.middlewareRegistered, true);
    assert.equal(store.getState().registrationApi.config.middlewareRegistered, true);
  });

  await test("Concurrent identical queries deduplicate, distinct arguments and clients stay separate", async () => {
    const before = calls.length;
    const clientBefore = clientCalls.length;
    const first = readAccount("same");
    const second = readAccount("same");
    const other = readAccount("different");
    const draft = readDraft("same");
    const results = await Promise.all([first.unwrap(), second.unwrap(), other.unwrap(), draft.unwrap()]);
    assert.deepEqual(results[0], results[1]);
    assert.notDeepEqual(results[0], results[2]);
    assert.match(results[3].data.path, /registration/);
    assert.equal(calls.length - before, 3);
    assert.deepEqual(clientCalls.slice(clientBefore).sort(), ["account", "account", "registration"]);
    assert.equal(accountState("same").isSuccess, true);
    assert.equal(draftState("same").isSuccess, true);
  });

  await test("Success envelope, absent data, 204, malformed response and validation", async () => {
    respond = request => {
      const path = new URL(request.url).pathname;
      if (path.endsWith("/empty")) return envelope(undefined);
      if (path.endsWith("/204")) return new Response(null, { status: 204 });
      if (path.endsWith("/html")) return new Response("<html>bad</html>");
      if (path.endsWith("/malformed")) return new Response(JSON.stringify({ success: true, message: "bad" }));
      if (path.endsWith("/validation")) return failure(400, "VALIDATION_ERROR", [{ field: "body.name", message: "Invalid" }]);
      return envelope({ value: 1 });
    };
    assert.deepEqual(await readAccount("value").unwrap(), { statusCode: 200, message: "OK", data: { value: 1 } });
    assert.deepEqual(await readAccount("empty").unwrap(), { statusCode: 200, message: "OK", data: null });
    assert.deepEqual(await readAccount("204").unwrap(), { statusCode: 204, message: null, data: null });
    for (const id of ["html", "malformed"]) await assert.rejects(readAccount(id).unwrap(), { kind: "unexpected" });
    await assert.rejects(readAccount("validation").unwrap(), { kind: "validation", errors: [{ field: "body.name", message: "Invalid" }] });
  });

  await test("Registration 401 never refreshes and mutations never retry", async () => {
    const before = calls.length;
    respond = () => failure(401, "AUTHENTICATION_ERROR");
    await assert.rejects(readDraft("expired").unwrap(), { kind: "registration-session" });
    await assert.rejects(store.dispatch(account.endpoints.mutateProbe.initiate("mutation")).unwrap(), { statusCode: 401 });
    assert.equal(calls.length - before, 2);
  });

  await test("Invalid API configuration is normalized without a transport request", async () => {
    const baseURL = authClient.defaults.baseURL;
    const before = calls.length;
    try {
      delete authClient.defaults.baseURL;
      await assert.rejects(readAccount("missing-config").unwrap(), { kind: "configuration" });
      assert.equal(calls.length, before);
    } finally {
      authClient.defaults.baseURL = baseURL;
    }
  });

  await test("Cancellation reaches Axios and prevents replay", async () => {
    const started = deferred();
    const done = deferred();
    respond = async request => {
      started.resolve(request.signal);
      await done.promise;
      return failure(401, "ACCESS_TOKEN_EXPIRED");
    };
    const before = calls.length;
    const query = readAccount("cancel");
    const signal = await started.promise;
    query.abort();
    await assert.rejects(query.unwrap(), { name: "AbortError" });
    assert.equal(signal.aborted, true);
    done.resolve();
    assert.equal(calls.length - before, 1);
  });

  await test("Tag invalidation remains inside each slice", async () => {
    resetAccountApiState(); resetRegistrationApiState();
    await openAccount(); await openDraft();
    let accountCalls = 0, registrationCalls = 0;
    respond = request => {
      if (request.url.includes("/account/")) accountCalls++;
      else registrationCalls++;
      return envelope(null);
    };
    await readAccount("tag").unwrap();
    await readDraft("tag").unwrap();
    store.dispatch(baseApi.util.invalidateTags(["CurrentUser"]));
    await Promise.all(store.dispatch(baseApi.util.getRunningQueriesThunk()));
    assert.equal(accountCalls, 2);
    assert.equal(registrationCalls, 1);
    store.dispatch(registrationApi.util.invalidateTags(["RegistrationDraft"]));
    await Promise.all(store.dispatch(registrationApi.util.getRunningQueriesThunk()));
    assert.equal(registrationCalls, 2);
    assert.equal(accountCalls, 2);
  });

  await test("Independent resets preserve the other cache", async () => {
    resetAccountApiState();
    assert.equal(accountState("tag").isUninitialized, true);
    assert.equal(draftState("tag").isSuccess, true);
    await openAccount();
    await readAccount("preserved").unwrap();
    resetRegistrationApiState();
    assert.equal(draftState("tag").isUninitialized, true);
    assert.equal(accountState("preserved").isSuccess, true);
    await openDraft();
  });

  await test("Confirmed expiration clears account only; temporary failures preserve it", async () => {
    respond = request => {
      if (request.url.endsWith("/auth/refresh")) throw new TypeError("fetch failed");
      if (request.url.endsWith("/temporary")) return failure(401, "ACCESS_TOKEN_EXPIRED");
      if (request.url.endsWith("/terminal")) return failure(401, "SESSION_REVOKED");
      return envelope(null);
    };
    await readDraft("preserved").unwrap();
    await assert.rejects(readAccount("temporary").unwrap(), { kind: "network" });
    assert.equal(accountState("preserved").isSuccess, true);
    await assert.rejects(readAccount("terminal").unwrap());
    assert.equal(accountState("preserved").isUninitialized, true);
    assert.equal(draftState("preserved").isSuccess, true);
    const before = calls.length;
    await assert.rejects(readAccount("blocked").unwrap(), { kind: "session-changed" });
    assert.equal(calls.length, before);
    await openAccount();
  });

  for (const [label, read, select, transition, outcome] of [
    ["account", readAccount, accountState, runAccountCacheTransition, "authenticated"],
    ["registration", readDraft, draftState, runRegistrationCacheTransition, "active-draft"],
  ]) {
    await test(label + " stale successes and failures, active subscription and transition block", async () => {
      for (const fails of [false, true]) {
        const started = deferred(), release = deferred(), changeStarted = deferred(), changeDone = deferred();
        respond = async () => { started.resolve(); await release.promise; return fails ? failure(409, "CONFLICT") : envelope({ old: true }); };
        const old = read("old-" + fails);
        await started.promise;
        const changing = transition(async () => { changeStarted.resolve(); await changeDone.promise; }, outcome);
        await changeStarted.promise;
        assert.equal(select("old-" + fails).data, undefined);
        const before = calls.length;
        await assert.rejects(read("blocked-" + fails).unwrap(), { kind: "session-changed" });
        assert.equal(calls.length, before);
        changeDone.resolve();
        await changing;
        const settled = await old;
        assert.equal(settled.data, undefined);
        release.resolve();
        respond = () => envelope({ current: true });
        assert.deepEqual((await read("old-" + fails).unwrap()).data, { current: true });
      }
    });
  }

  await test("No serializability warnings; one interceptor installation per client", () => {
    assert.deepEqual(warnings, []);
    let authResponses = 0, registrationResponses = 0;
    authClient.interceptors.response.forEach(() => authResponses++);
    registrationClient.interceptors.response.forEach(() => registrationResponses++);
    assert.equal(authResponses, 1);
    assert.equal(registrationResponses, 1);
    resetAccountApiState();
    resetRegistrationApiState();
  });

  await test("Logout leaves subscribed account queries blocked and transitions reset exactly once", async () => {
    await openAccount();
    respond = () => envelope({ current: true });
    const active = readAccount("logout");
    await active.unwrap();
    const originalDispatch = store.dispatch;
    let resets = 0;
    store.dispatch = action => {
      if (baseApi.util.resetApiState.match(action)) resets++;
      return originalDispatch(action);
    };
    try {
      await runAccountCacheTransition(async () => {}, "anonymous");
      assert.equal(resets, 1);
      assert.equal(accountState("logout").data, undefined);
      const before = calls.length;
      await assert.rejects(active.refetch().unwrap(), { kind: "session-changed" });
      assert.equal(calls.length, before);
    } finally {
      store.dispatch = originalDispatch;
      resetAccountApiState();
    }
  });

  await test("Base query discards obsolete results even when a transport ignores cancellation", async () => {
    for (const fails of [false, true]) {
      const boundary = createCacheBoundary();
      const started = deferred();
      const release = deferred();
      const transport = { request: async () => {
        started.resolve();
        await release.promise;
        if (fails) throw { kind: "http", statusCode: 409, message: "Old draft details" };
        return { status: 200, data: { success: true, statusCode: 200, message: "Old draft", data: { obsolete: true } } };
      } };
      const query = axiosBaseQuery(transport, boundary, false);
      const pending = query({ url: "/probe" }, { signal: new AbortController().signal });
      await started.promise;
      boundary.reopen(boundary.invalidate());
      release.resolve();
      const result = await pending;
      assert.equal(result.error.kind, "session-changed");
      assert.equal(result.data, undefined);
      assert.doesNotMatch(JSON.stringify(result), /Old draft|obsolete/);
    }
  });

  await test("Lazy client loading cannot dispatch a cancelled or superseded query", async () => {
    for (const cancel of [true, false]) {
      const boundary = createCacheBoundary();
      const loading = deferred();
      const controller = new AbortController();
      let requests = 0;
      const query = axiosBaseQuery(() => loading.promise, boundary, true);
      const pending = query({ url: "/probe" }, { signal: controller.signal });
      if (cancel) controller.abort();
      else boundary.reopen(boundary.invalidate());
      loading.resolve({ request: async () => { requests++; throw new Error("Unexpected transport"); } });
      assert.equal((await pending).error.kind, cancel ? "cancelled" : "session-changed");
      assert.equal(requests, 0);
    }
  });
} finally {
  console.error = originalError;
  globalThis.fetch = originalFetch;
  await server.close();
}
