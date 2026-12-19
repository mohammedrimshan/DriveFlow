import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import axios, { AxiosError, AxiosHeaders } from "axios";
import { createServer } from "vite";

process.env.VITE_API_BASE_URL = "http://api.example.invalid/api/v1";
const server = await createServer({ envDir: false, server: { middlewareMode: true, ws: false } });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const turn = () => new Promise(setImmediate);

// Deterministic model of the Web Locks shared/exclusive queue.
function lockManager() {
  const queue = [];
  let readers = 0;
  let writer = false;
  const history = [];
  function drain() {
    while (queue.length) {
      const item = queue[0];
      if (writer || item.mode === "exclusive" && readers) return;
      queue.shift();
      item.signal.removeEventListener("abort", item.abort);
      if (item.mode === "exclusive") writer = true;
      else readers++;
      history.push("enter:" + item.mode);
      Promise.resolve().then(item.operation).then(
        value => finish(item, () => item.resolve(value)),
        error => finish(item, () => item.reject(error)),
      );
    }
  }
  function finish(item, settle) {
    history.push("leave:" + item.mode);
    if (item.mode === "exclusive") writer = false;
    else readers--;
    settle();
    drain();
  }
  return {
    history,
    request(mode, signal, operation) {
      return new Promise((resolve, reject) => {
        const entry = { mode, signal, operation, resolve, reject, abort() {
          const index = queue.indexOf(entry);
          if (index >= 0) queue.splice(index, 1);
          reject(new DOMException("Aborted", "AbortError"));
          drain();
        } };
        if (signal.aborted) return entry.abort();
        queue.push(entry);
        signal.addEventListener("abort", entry.abort, { once: true });
        drain();
      });
    },
  };
}

function sharedBrowser() {
  let value = null;
  const locks = lockManager();
  const listeners = new Set();
  const messages = [];
  const records = [];
  return {
    locks, messages, records,
    read: () => value,
    environment(deliver = true) {
      let listener;
      return {
        read: () => value,
        write: next => { value = next; records.push(JSON.parse(next)); },
        lock: locks.request,
        randomId: randomUUID,
        notify(event) {
          messages.push(event);
          if (deliver) for (const peer of listeners) if (peer !== listener) peer(event);
        },
        subscribe(callback) {
          listener = callback;
          listeners.add(callback);
          return () => listeners.delete(callback);
        },
      };
    },
    storageEvent() { for (const listener of listeners) listener(); },
    send(event) { for (const listener of listeners) listener(event); },
    replace(raw) { value = raw; },
  };
}

const ok = config => ({ config, status: 200, statusText: "OK", headers: new AxiosHeaders(), data: {} });
const expired = config => new AxiosError("Synthetic rejected access", undefined, config, undefined, {
  config, status: 401, statusText: "Unauthorized", headers: new AxiosHeaders(),
  data: { success: false, statusCode: 401, errorCode: "ACCESS_TOKEN_EXPIRED", message: "Expired" },
});

try {
  const { createCrossTabAuthCoordinator, AUTH_SYNC_KEY } = await server.ssrLoadModule("/src/shared/api/session/cross-tab-auth-coordinator.ts");
  const { createRefreshCoordinator } = await server.ssrLoadModule("/src/shared/api/session/refresh-coordinator.ts");
  const { installAuthInterceptor } = await server.ssrLoadModule("/src/shared/api/interceptors/auth-interceptor.ts");
  const { createCacheBoundary } = await server.ssrLoadModule("/src/shared/api/session/cache-boundary.ts");
  function tab(browser, adapter, refresh, deliver = true) {
    const cross = createCrossTabAuthCoordinator(browser.environment(deliver));
    const session = createRefreshCoordinator(refresh, cross);
    cross.subscribe((next, previous) => {
      if (next.epoch !== previous.epoch || next.phase === "uncertain" || next.operation === "invalidated") session.invalidateExternal();
    });
    const client = axios.create({ adapter });
    installAuthInterceptor(client, session);
    return { cross, session, client, get: options => client.get("/auth/me", { authReplay: "protected-read", ...options }) };
  }

  await test("Five concurrent reads across two tabs produce one refresh, without recursive replay locks", async () => {
    const browser = sharedBrowser();
    const allDispatched = deferred();
    let requests = 0, refreshes = 0, valid = false;
    const adapter = async config => {
      requests++;
      if (valid) return ok(config);
      if (requests === 5) allDispatched.resolve();
      await allDispatched.promise;
      throw expired(config);
    };
    const refresh = async () => { refreshes++; valid = true; };
    const a = tab(browser, adapter, refresh);
    const b = tab(browser, adapter, refresh);
    const results = await Promise.all([a.get(), b.get(), a.get(), b.get(), a.get()]);
    assert.equal(results.length, 5);
    assert.equal(requests, 10);
    assert.equal(refreshes, 1);
    assert.equal(a.cross.read().revision, 1);
    assert.equal(b.cross.read().revision, 1);
    a.cross.dispose();
    b.cross.dispose();
  });

  await test("Refresh completes before logout and the obsolete replay is rejected", async () => {
    const browser = sharedBrowser();
    const entered = deferred(), release = deferred();
    const a = tab(browser, async config => { throw expired(config); }, async () => { entered.resolve(); await release.promise; });
    const b = tab(browser, async config => ok(config), async () => assert.fail("Unexpected refresh"));
    b.cross.read();
    const request = assert.rejects(a.get(), { kind: "session-changed" });
    await entered.promise;
    let logout = false;
    const ending = b.session.runSessionTransition(async () => { logout = true; return true; }, "logout");
    await turn();
    assert.equal(logout, false);
    release.resolve();
    await ending;
    await request;
    assert.equal(b.cross.read().operation, "logout");
    assert.equal(logout, true);
    a.cross.dispose();
    b.cross.dispose();
  });

  await test("Queued refresh and stale logout cannot act on a replacement account", async () => {
    const browser = sharedBrowser();
    const a = createCrossTabAuthCoordinator(browser.environment());
    const b = createCrossTabAuthCoordinator(browser.environment());
    const old = a.read();
    const bOld = b.read();
    const entered = deferred(), release = deferred();
    const replacement = a.transition(old, "login", async () => { entered.resolve(); await release.promise; });
    await entered.promise;
    const refresh = assert.rejects(b.refresh(bOld, async () => assert.fail("Stale refresh"), async () => "uncertain"), { kind: "session-changed" });
    const logout = assert.rejects(b.transition(bOld, "logout", async () => assert.fail("Stale logout")), { kind: "session-changed" });
    release.resolve();
    await Promise.all([replacement, refresh, logout]);
    assert.equal(a.read().operation, "login");
    a.dispose();
    b.dispose();
  });

  await test("Logout first rejects queued refresh and a queued protected mutation", async () => {
    const browser = sharedBrowser();
    const a = createCrossTabAuthCoordinator(browser.environment());
    const b = createCrossTabAuthCoordinator(browser.environment());
    const original = b.read();
    const entered = deferred(), release = deferred();
    const logout = a.transition(a.read(), "logout", async () => { entered.resolve(); await release.promise; return true; });
    await entered.promise;
    const refresh = assert.rejects(b.refresh(original, async () => assert.fail("Logged-out refresh"), async () => "uncertain"), { kind: "session-changed" });
    const mutation = assert.rejects(b.transport(original, async () => assert.fail("Logged-out mutation")), { kind: "session-changed" });
    release.resolve();
    await Promise.all([logout, refresh, mutation]);
    assert.equal(b.read().operation, "logout");
    a.dispose(); b.dispose();
  });

  await test("Missed account replacement prevents stale logout intent from capturing the new account", async () => {
    const browser = sharedBrowser();
    const a = createCrossTabAuthCoordinator(browser.environment(false));
    const b = createCrossTabAuthCoordinator(browser.environment(false));
    b.read();
    await a.transition(a.read(), "login", async () => {});
    assert.throws(() => b.captureIntent(), { kind: "session-changed" });
    assert.equal(b.read().operation, "login");
    a.dispose(); b.dispose();
  });

  await test("Login transition releases exclusive lock before current-user query", async () => {
    const browser = sharedBrowser();
    const a = tab(browser, async config => ok(config), async () => assert.fail("Unexpected refresh"));
    await a.session.runSessionTransition(async () => "local-expected-identity");
    await a.get();
    assert.deepEqual(browser.locks.history, ["enter:exclusive", "leave:exclusive", "enter:shared", "leave:shared"]);
    a.cross.dispose();
  });

  await test("Cancelled queued read never dispatches; acquisition timeout fails closed", async () => {
    const browser = sharedBrowser();
    const a = createCrossTabAuthCoordinator(browser.environment());
    const b = createCrossTabAuthCoordinator(browser.environment(), 5);
    const entered = deferred(), release = deferred();
    const owner = b.read();
    const holder = a.transition(a.read(), "login", async () => { entered.resolve(); await release.promise; });
    await entered.promise;
    const controller = new AbortController();
    const cancelled = assert.rejects(b.transport(owner, async () => assert.fail("Cancelled dispatch"), controller.signal), { kind: "cancelled" });
    controller.abort();
    await cancelled;
    await assert.rejects(b.transport(owner, async () => assert.fail("Timed-out dispatch")), { kind: "configuration" });
    release.resolve();
    await holder;
    a.dispose();
    b.dispose();
  });

  await test("Missed and duplicate notifications reconcile through shared storage, without resetting on refresh", async () => {
    const browser = sharedBrowser();
    const a = createCrossTabAuthCoordinator(browser.environment(false));
    const b = createCrossTabAuthCoordinator(browser.environment(false));
    const account = createCacheBoundary(), registration = createCacheBoundary();
    const draftGeneration = registration.capture();
    b.read();
    b.subscribe((next, previous) => { if (next.epoch !== previous.epoch) account.invalidate(); });
    await a.transition(a.read(), "login", async () => {});
    assert.equal(account.currentGeneration(), 0);
    browser.storageEvent();
    assert.equal(account.currentGeneration(), 1);
    browser.send(browser.messages[0]);
    browser.storageEvent();
    assert.equal(account.currentGeneration(), 1);
    await a.refresh(a.read(), async () => {}, async () => "uncertain");
    browser.storageEvent();
    assert.equal(account.currentGeneration(), 1);
    assert.equal(registration.isCurrent(draftGeneration), true);
    const newcomer = createCrossTabAuthCoordinator(browser.environment());
    assert.equal(newcomer.read().revision, 1);
    a.dispose(); b.dispose(); newcomer.dispose();
  });

  await test("Abandoned logout is uncertain, blocks refresh and replacement, and permits explicit logout retry", async () => {
    const browser = sharedBrowser();
    const a = createCrossTabAuthCoordinator(browser.environment());
    // Simulate a document disappearing after its pending record was committed.
    browser.replace(JSON.stringify({ ...a.read(), epoch: randomUUID(), sequence: 1, phase: "pending", operation: "logout" }));
    const recovered = await a.reconcile();
    assert.equal(recovered.phase, "uncertain");
    await assert.rejects(a.refresh(recovered, async () => assert.fail("Unexpected refresh"), async () => "uncertain"), { kind: "configuration" });
    await assert.rejects(a.transition(recovered, "login", async () => assert.fail("Unexpected replacement")), { kind: "configuration" });
    await a.transition(recovered, "logout", async () => true);
    assert.equal(a.read().phase, "settled");
    assert.equal(a.read().operation, "logout");
    a.dispose();
  });

  await test("Interrupted refresh is never automatically repeated and explicit login can recover", async () => {
    const browser = sharedBrowser();
    const a = createCrossTabAuthCoordinator(browser.environment());
    let calls = 0;
    await assert.rejects(a.refresh(a.read(), async () => { calls++; throw new Error("Lost reply"); }, async () => "uncertain"));
    assert.equal(a.read().phase, "uncertain");
    await assert.rejects(a.refresh(a.read(), async () => { calls++; }, async () => "uncertain"), { kind: "configuration" });
    assert.equal(calls, 1);
    await a.transition(a.read(), "login", async () => {});
    assert.equal(a.read().phase, "settled");
    a.dispose();
  });

  await test("A queued refresh does not repeat a peer's rate-limited attempt", async () => {
    const browser = sharedBrowser();
    const a = createCrossTabAuthCoordinator(browser.environment());
    const b = createCrossTabAuthCoordinator(browser.environment());
    const original = b.read();
    let calls = 0;
    const entered = deferred(), release = deferred();
    const failure = assert.rejects(a.refresh(a.read(), async () => {
      calls++;
      entered.resolve();
      await release.promise;
      throw new Error("Synthetic HTTP 429");
    }, async () => "retryable"));
    await entered.promise;
    const queued = assert.rejects(b.refresh(original, async () => { calls++; }, async () => "retryable"), { kind: "configuration" });
    release.resolve();
    await Promise.all([failure, queued]);
    assert.equal(calls, 1);
    await b.refresh(b.read(), async () => { calls++; }, async () => "retryable");
    assert.equal(calls, 2);
    a.dispose(); b.dispose();
  });

  await test("Unavailable coordination, malformed metadata and direct cookie writes fail closed", async () => {
    const cross = createCrossTabAuthCoordinator(undefined);
    const session = createRefreshCoordinator(async () => assert.fail("Unexpected refresh"), cross);
    const client = axios.create({ adapter: async () => assert.fail("Unexpected transport") });
    installAuthInterceptor(client, session);
    await assert.rejects(client.get("/auth/me"), { kind: "configuration" });
    await assert.rejects(client.post("/auth/login"), { kind: "session-changed" });
    await assert.rejects(session.runSessionTransition(async () => assert.fail("Unexpected transition")), { kind: "configuration" });
    const browser = sharedBrowser();
    const a = createCrossTabAuthCoordinator(browser.environment());
    browser.replace(JSON.stringify({ version: 1, token: "synthetic-secret" }));
    assert.throws(() => a.read(), { kind: "configuration" });
    a.dispose(); cross.dispose();
  });

  await test("Coordination records and events contain only validated non-sensitive fields", async () => {
    const browser = sharedBrowser();
    const a = createCrossTabAuthCoordinator(browser.environment());
    const b = createCrossTabAuthCoordinator(browser.environment());
    b.read();
    let changes = 0;
    b.subscribe(() => { changes++; });
    browser.send({ version: 1, type: "auth-state-changed", sequence: 10, password: "synthetic-secret" });
    assert.equal(changes, 0);
    await a.transition(a.read(), "login", async () => ({ id: "synthetic-user", role: "STAFF" }));
    await a.refresh(a.read(), async () => {}, async () => "uncertain");
    for (const event of browser.messages) assert.deepEqual(Object.keys(event).sort(), ["sequence", "type", "version"]);
    for (const record of browser.records) assert.deepEqual(Object.keys(record).sort(), ["epoch", "operation", "phase", "revision", "sequence", "version"]);
    assert.ok(!JSON.stringify([browser.records, browser.messages]).includes("synthetic-user"));
    assert.equal(AUTH_SYNC_KEY, "driveflow:auth:v1");
    a.dispose(); b.dispose();
  });

  await test("Browser lifecycle services use exclusive login/logout then shared identity, and remote cache reset preserves drafts", async () => {
    const locks = lockManager();
    const storage = new Map();
    const browserWindow = new EventTarget();
    const browserDocument = new EventTarget();
    browserDocument.visibilityState = "visible";
    browserWindow.isSecureContext = true;
    browserWindow.localStorage = {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    };
    const saved = new Map(["window", "document", "navigator", "BroadcastChannel", "fetch"].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
    const setGlobal = (key, value) => Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    const user = {
      id: "synthetic-account-one", email: null, phone: "+919876543210", role: "STUDENT",
      accountStatus: "ACTIVE", verificationStatus: "INCOMPLETE", isEmailVerified: false, isPhoneVerified: true,
      lastLoginAt: null, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
    };
    let identity = user;
    let signedIn = false;
    const calls = [];
    const success = data => new Response(JSON.stringify({ success: true, statusCode: 200, message: "OK", data }), { headers: { "content-type": "application/json" } });
    const failure = () => new Response(JSON.stringify({ success: false, statusCode: 401, message: "Rejected", errorCode: "AUTHENTICATION_ERROR" }), { status: 401, headers: { "content-type": "application/json" } });
    const mockFetch = async request => {
      const route = new URL(request.url).pathname;
      calls.push(route);
      if (route.endsWith("/login")) { signedIn = true; return success(identity); }
      if (route.endsWith("/logout")) { signedIn = false; return success(null); }
      if (route.endsWith("/draft")) return success({ revision: 5 });
      return signedIn ? success(identity) : failure();
    };
    const runtime = await createServer({ envDir: false, server: { middlewareMode: true, ws: false } });
    let coordination, peer, draft;
    try {
      setGlobal("window", browserWindow);
      setGlobal("document", browserDocument);
      setGlobal("navigator", { locks: { request: (_name, options, operation) => locks.request(options.mode, options.signal, operation) } });
      // Deliberately disable BroadcastChannel to exercise the storage event fallback.
      setGlobal("BroadcastChannel", undefined);
      setGlobal("fetch", mockFetch);
      const lifecycle = await runtime.ssrLoadModule("/src/features/auth/session/auth-lifecycle.ts");
      const { signIn } = await runtime.ssrLoadModule("/src/features/auth/services/login-service.ts");
      const { signOut } = await runtime.ssrLoadModule("/src/features/auth/services/logout-service.ts");
      const { store, resetAccountApiState, resetRegistrationApiState } = await runtime.ssrLoadModule("/src/app/store/store.ts");
      const { currentUserApi } = await runtime.ssrLoadModule("/src/features/auth/api/current-user-api.ts");
      const { registrationApi } = await runtime.ssrLoadModule("/src/shared/api/registration-api.ts");
      ({ browserAuthCoordination: coordination } = await runtime.ssrLoadModule("/src/shared/api/session/browser-auth-coordination.ts"));
      const selectIdentity = () => currentUserApi.endpoints.currentUser.select()(store.getState()).data;
      await lifecycle.initializeAuthentication();
      assert.equal(lifecycle.getAuthLifecycleState().status, "unauthenticated");
      assert.equal((await signIn({ identifier: "student@example.invalid", password: "synthetic-password" })).success, true);
      assert.equal(selectIdentity().id, user.id);
      assert.deepEqual(locks.history.slice(-4), ["enter:exclusive", "leave:exclusive", "enter:shared", "leave:shared"]);
      const draftApi = registrationApi.injectEndpoints({ endpoints: build => ({ draft: build.query({ query: () => ({ url: "/probe/draft" }) }) }) });
      draft = store.dispatch(draftApi.endpoints.draft.initiate());
      await draft.unwrap();
      const publishStorage = () => {
        const event = new Event("storage");
        Object.defineProperties(event, { key: { value: AUTH_SYNC_KEY }, storageArea: { value: browserWindow.localStorage } });
        browserWindow.dispatchEvent(event);
      };
      peer = createCrossTabAuthCoordinator({
        read: () => storage.get(AUTH_SYNC_KEY) ?? null,
        write: value => storage.set(AUTH_SYNC_KEY, value),
        lock: locks.request, randomId: randomUUID, notify: publishStorage, subscribe: () => () => {},
      });
      const restored = deferred();
      const unsubscribe = lifecycle.subscribeToAuthLifecycle(() => {
        if (lifecycle.getAuthLifecycleState().status === "authenticated" && selectIdentity()?.id === "synthetic-account-two") restored.resolve();
      });
      await peer.transition(peer.read(), "login", async () => { identity = { ...user, id: "synthetic-account-two" }; });
      await restored.promise;
      unsubscribe();
      assert.equal(selectIdentity().id, "synthetic-account-two");
      assert.deepEqual(draftApi.endpoints.draft.select()(store.getState()).data.data, { revision: 5 });
      assert.equal(await signOut(), true);
      assert.equal(lifecycle.getAuthLifecycleState().status, "unauthenticated");
      assert.equal(selectIdentity(), undefined);
      assert.deepEqual(draftApi.endpoints.draft.select()(store.getState()).data.data, { revision: 5 });
      assert.ok(!JSON.stringify([...storage.values()]).includes("synthetic-account"));
      assert.equal(calls.filter(path => path.endsWith("/login")).length, 1);
      assert.equal(calls.filter(path => path.endsWith("/logout")).length, 1);
      resetAccountApiState();
      resetRegistrationApiState();
    } finally {
      draft?.unsubscribe();
      peer?.dispose();
      coordination?.dispose();
      for (const [key, descriptor] of saved) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else delete globalThis[key];
      }
      await runtime.close();
    }
  });
} finally {
  await server.close();
}
