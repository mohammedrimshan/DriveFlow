import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router";
import { createServer } from "vite";

process.env.VITE_API_BASE_URL = "http://api.example.invalid/api/v1";
const server = await createServer({ envDir: false, server: { middlewareMode: true, ws: false } });
const originalFetch = globalThis.fetch;
const user = {
  id: "synthetic-identity", email: null, phone: "+919876543210", role: "STUDENT",
  accountStatus: "ACTIVE", verificationStatus: "INCOMPLETE", isEmailVerified: false,
  isPhoneVerified: true, lastLoginAt: null, createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};
const authenticated = { status: "authenticated", generation: 3 };
const anonymous = { status: "unauthenticated" };
const restoring = { status: "initializing", operation: "restore" };
const transitioning = { status: "initializing", operation: "transition" };
const failure = operation => ({ status: "recoverable-failure", operation, message: "Synthetic recovery" });
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

try {
  const { resolveAuthenticatedUser } = await server.ssrLoadModule("/src/features/auth/guards/guard-state.ts");
  const { decideAuthGuard, decideGuestGuard, decideRoleGuard } = await server.ssrLoadModule("/src/features/auth/guards/guard-decisions.ts");
  const { ROUTES } = await server.ssrLoadModule("/src/shared/constants/routes.ts");
  const { USER_ROLES, VERIFICATION_STATUSES } = await server.ssrLoadModule("/src/shared/constants/account-values.ts");
  const { ROLE_DASHBOARD_ROUTES } = await server.ssrLoadModule("/src/shared/config/route-authorization.ts");
  const destinations = { STUDENT: "studentDashboard", STAFF: "staffDashboard", SUPER_ADMIN: "superAdminDashboard" };
  const stateFor = (role = "STUDENT", verificationStatus = "INCOMPLETE") => resolveAuthenticatedUser(authenticated, { ...user, role, verificationStatus }, true);

  // Pure decisions are verified independently from component rendering.
  await test("Pure: protected content requires a confirmed active current-generation identity", () => {
    assert.equal(resolveAuthenticatedUser(authenticated, user, true).status, "authenticated");
    for (const cached of [undefined, null, {}, { ...user, accountStatus: "BLOCKED" }, { ...user, role: "UNKNOWN" }]) {
      const state = resolveAuthenticatedUser(authenticated, cached, true);
      assert.equal(state.status, "inconsistent-identity");
      assert.equal(decideAuthGuard(state, ROUTES.studentDashboard).action, "recovery");
    }
    assert.equal(resolveAuthenticatedUser(authenticated, user, false).status, "inconsistent-identity");
  });

  await test("Pure: initialization, transitions and anonymous states withhold cached identity", () => {
    for (const lifecycle of [restoring, transitioning, anonymous]) {
      assert.deepEqual(resolveAuthenticatedUser(lifecycle, user, true), lifecycle);
    }
    assert.deepEqual(decideAuthGuard(restoring, ROUTES.studentDashboard), { action: "loading", operation: "restore" });
    assert.deepEqual(decideAuthGuard(transitioning, ROUTES.studentDashboard), { action: "loading", operation: "transition" });
    assert.deepEqual(decideAuthGuard(anonymous, ROUTES.studentDashboard), {
      action: "redirect", to: ROUTES.login, state: { intendedDestination: "studentDashboard" },
    });
  });

  await test("Pure: only registered intended dashboard identifiers are captured", () => {
    for (const role of USER_ROLES) {
      const destination = destinations[role];
      assert.deepEqual(decideAuthGuard(anonymous, ROUTES[destination]).state, { intendedDestination: destination });
    }
    for (const path of ["/student", "/student/unknown", "/student/dashboard?token=x", "//external.example", "https://external.example", "/login", "/students/register"]) {
      assert.equal(decideAuthGuard(anonymous, path).state, undefined);
    }
  });

  await test("Pure: role guards enforce the complete role matrix and reject non-role routes", () => {
    for (const role of USER_ROLES) {
      for (const permitted of USER_ROLES) {
        const destination = destinations[permitted];
        const decision = decideRoleGuard(stateFor(role), destination, ROUTES[destination]);
        assert.deepEqual(decision, role === permitted ? { action: "outlet", generation: 3 } : { action: "redirect", to: ROUTES.unauthorized });
      }
      assert.deepEqual(decideRoleGuard(stateFor(role), "register", ROUTES.register), { action: "redirect", to: ROUTES.unauthorized });
    }
  });

  await test("Pure: all five active Student verification statuses retain dashboard access", () => {
    for (const status of VERIFICATION_STATUSES) {
      assert.deepEqual(decideRoleGuard(stateFor("STUDENT", status), "studentDashboard", ROUTES.studentDashboard), { action: "outlet", generation: 3 });
    }
  });

  await test("Pure: guest redirects use authorized identifiers and safe role fallback", () => {
    for (const role of USER_ROLES) {
      for (const destination of Object.values(destinations)) {
        assert.deepEqual(decideGuestGuard(stateFor(role), "login", { intendedDestination: destination }), {
          action: "redirect", to: ROLE_DASHBOARD_ROUTES[role],
        });
      }
      for (const intendedDestination of ["https://external.example", "//external.example", "login", "forgotPassword", "unauthorized", "constructor"]) {
        assert.equal(decideGuestGuard(stateFor(role), "login", { intendedDestination }).to, ROLE_DASHBOARD_ROUTES[role]);
      }
    }
    assert.equal(decideGuestGuard(anonymous, "forgotPassword", null).action, "outlet");
  });

  await test("Pure: login retains its Outlet through local submission and recovery, redirects only after confirmation", () => {
    for (const lifecycle of [anonymous, restoring, transitioning, failure("restore"), failure("logout"), failure("sign-in")]) {
      assert.deepEqual(decideGuestGuard(lifecycle, "login", null), { action: "outlet" });
    }
    assert.equal(decideGuestGuard({ status: "inconsistent-identity" }, "login", null).action, "recovery");
    assert.equal(decideGuestGuard(transitioning, "forgotPassword", null).action, "loading");
    assert.equal(decideGuestGuard(stateFor(), "login", null).action, "redirect");
  });

  await test("Pure: every recoverable operation retains its own recovery action", () => {
    for (const operation of ["restore", "logout", "sign-in"]) {
      const state = failure(operation);
      const expected = { action: "recovery", operation, message: state.message };
      assert.deepEqual(decideAuthGuard(state, ROUTES.studentDashboard), expected);
      assert.deepEqual(decideRoleGuard(state, "studentDashboard", ROUTES.studentDashboard), expected);
      assert.deepEqual(decideGuestGuard(state, "forgotPassword", null), expected);
    }
  });

  const lifecycle = await server.ssrLoadModule("/src/features/auth/session/auth-lifecycle.ts");
  const { store, runAccountCacheTransition, resetAccountApiState } = await server.ssrLoadModule("/src/app/store/store.ts");
  const { accountCacheBoundary } = await server.ssrLoadModule("/src/shared/api/session/cache-boundary.ts");
  const { authSession, invalidateExternalAuthSession } = await server.ssrLoadModule("/src/shared/api/session/auth-session.ts");
  const { AuthGuard } = await server.ssrLoadModule("/src/features/auth/guards/auth-guard.tsx");
  const { GuestOnlyGuard } = await server.ssrLoadModule("/src/features/auth/guards/guest-only-guard.tsx");
  const { RoleGuard } = await server.ssrLoadModule("/src/features/auth/guards/role-guard.tsx");
  const { GuardView } = await server.ssrLoadModule("/src/features/auth/guards/guard-view.tsx");
  const { currentUserApi } = await server.ssrLoadModule("/src/features/auth/api/current-user-api.ts");
  let requests = 0;
  let responseUser = user;
  globalThis.fetch = async () => {
    requests++;
    return new Response(JSON.stringify({ success: true, statusCode: 200, message: "OK", data: responseUser }), { headers: { "content-type": "application/json" } });
  };

  // Actual React component static rendering with the real store, hooks and nested router Outlets.
  // Static rendering does not execute Navigate effects or prove client-side mount identity.
  function renderGuard(guard, path, marker = "Guarded child") {
    return renderToStaticMarkup(h(Provider, { store }, h(MemoryRouter, { initialEntries: [path] },
      h(Routes, null, h(Route, { element: guard }, h(Route, { path, element: h("div", null, marker) }))))));
  }
  const protectedPage = () => renderGuard(h(AuthGuard), ROUTES.studentDashboard);
  const loginPage = () => renderGuard(h(GuestOnlyGuard, { destination: "login" }), ROUTES.login, "Login form outlet");
  const studentPage = () => renderGuard(h(RoleGuard, { destination: "studentDashboard" }), ROUTES.studentDashboard);

  await test("Rendering: guards use existing selectors, withhold future dashboard and preserve login Outlet during startup", () => {
    assert.match(protectedPage(), /role="status"/);
    assert.doesNotMatch(protectedPage(), /Guarded child/);
    assert.match(loginPage(), /Login form outlet/);
    assert.equal(requests, 0);
  });

  await test("Rendering: confirmed identity displays authorized Outlet without additional requests", async () => {
    await lifecycle.initializeAuthentication();
    assert.equal(lifecycle.getAuthLifecycleState().status, "authenticated");
    assert.match(protectedPage(), /Guarded child/);
    assert.match(studentPage(), /Guarded child/);
    assert.doesNotMatch(renderGuard(h(RoleGuard, { destination: "staffDashboard" }), ROUTES.staffDashboard), /Guarded child/);
    assert.doesNotMatch(loginPage(), /Login form outlet/);
    assert.equal(requests, 1);
  });

  await test("Rendering: ordinary refresh preserves the confirmed generation and protected Outlet decision", async () => {
    const before = lifecycle.getAuthLifecycleState();
    const capture = authSession.capture();
    assert.ok(capture.snapshot);
    await authSession.refresh(capture.snapshot);
    assert.equal(lifecycle.getAuthLifecycleState(), before);
    assert.deepEqual(decideAuthGuard(resolveAuthenticatedUser(before, user, true), ROUTES.studentDashboard), {
      action: "outlet", generation: before.generation,
    });
    assert.match(studentPage(), /Guarded child/);
    assert.equal(requests, 2);
  });

  await test("Rendering: blocked account generation with cached identity fails closed", async () => {
    const generation = accountCacheBoundary.invalidate();
    assert.equal(currentUserApi.endpoints.currentUser.select()(store.getState()).data.id, user.id);
    assert.match(protectedPage(), /role="alert"/);
    assert.doesNotMatch(protectedPage(), /Guarded child/);
    assert.doesNotMatch(loginPage(), /Login form outlet/);
    assert.equal(requests, 2);
    accountCacheBoundary.reopen(generation);
    assert.match(protectedPage(), /role="alert"/);
    await lifecycle.retryAuthentication();
    assert.match(protectedPage(), /Guarded child/);
    assert.equal(requests, 3);
  });

  await test("Rendering: account replacement withholds protected content, preserves login Outlet and reevaluates the role", async () => {
    const gate = deferred();
    const replacement = runAccountCacheTransition(() => gate.promise, "authenticated");
    assert.match(protectedPage(), /role="status"/);
    assert.doesNotMatch(protectedPage(), /Guarded child/);
    assert.match(loginPage(), /Login form outlet/);
    gate.resolve();
    await replacement;
    responseUser = { ...user, id: "replacement", role: "STAFF" };
    await lifecycle.confirmCurrentUser(accountCacheBoundary.currentGeneration());
    assert.doesNotMatch(studentPage(), /Guarded child/);
    assert.match(renderGuard(h(RoleGuard, { destination: "staffDashboard" }), ROUTES.staffDashboard), /Guarded child/);
    assert.doesNotMatch(loginPage(), /Login form outlet/);
    assert.equal(requests, 4);
  });

  await test("Rendering: external transition notification withholds content until replacement identity is confirmed", async () => {
    invalidateExternalAuthSession();
    assert.match(protectedPage(), /role="status"/);
    assert.doesNotMatch(renderGuard(h(RoleGuard, { destination: "staffDashboard" }), ROUTES.staffDashboard), /Guarded child/);
    assert.match(loginPage(), /Login form outlet/);
    assert.equal(requests, 4);
    const generation = accountCacheBoundary.currentGeneration();
    accountCacheBoundary.reopen(generation);
    responseUser = user;
    await lifecycle.confirmCurrentUser(generation);
    assert.match(studentPage(), /Guarded child/);
    assert.doesNotMatch(renderGuard(h(RoleGuard, { destination: "staffDashboard" }), ROUTES.staffDashboard), /Guarded child/);
    assert.equal(requests, 5);
  });

  await test("Rendering: missing identity and each recovery presentation remain fail closed", () => {
    resetAccountApiState();
    assert.match(protectedPage(), /role="alert"/);
    assert.doesNotMatch(protectedPage(), /Guarded child/);
    for (const [operation, label] of [["restore", "Try Again"], ["logout", "Retry Sign Out"], ["sign-in", "Sign In Again"]]) {
      const decision = decideAuthGuard(failure(operation), ROUTES.studentDashboard);
      const markup = renderGuard(h(GuardView, { decision }), ROUTES.studentDashboard);
      assert.match(markup, /role="alert"/);
      assert.ok(markup.includes(label));
      assert.doesNotMatch(markup, /Guarded child/);
    }
    assert.equal(requests, 5);
  });

  await test("Rendering: confirmed logout hides protected content and restores the login Outlet", () => {
    lifecycle.finishUnauthenticated();
    assert.doesNotMatch(protectedPage(), /Guarded child/);
    assert.match(loginPage(), /Login form outlet/);
    assert.equal(requests, 5);
    resetAccountApiState();
  });
} finally {
  globalThis.fetch = originalFetch;
  await server.close();
}
