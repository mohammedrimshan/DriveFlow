import assert from "node:assert/strict";
import { test } from "node:test";
import { Children, createElement as h, Suspense } from "react";
import { renderToPipeableStream } from "react-dom/server";
import { PassThrough } from "node:stream";
import { Provider } from "react-redux";
import { MemoryRouter, Navigate } from "react-router";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { createServer } from "vite";

process.env.VITE_API_BASE_URL = "http://api.example.invalid/api/v1";
const server = await createServer({ envDir: false, server: { middlewareMode: true, ws: false } });
const originalFetch = globalThis.fetch;
const user = {
  id: "synthetic-student", email: "student@example.invalid", phone: null, role: "STUDENT",
  accountStatus: "ACTIVE", verificationStatus: "INCOMPLETE", isEmailVerified: false,
  isPhoneVerified: false, lastLoginAt: null, createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};
const credentials = { identifier: "student@example.invalid", password: "synthetic-password" };
const calls = [];
let responseUser = user;
let failLogin = false;
let failLogout = false;
globalThis.fetch = async request => {
  const route = new URL(request.url).pathname;
  calls.push(route);
  if ((failLogin && route.endsWith("/login")) || (failLogout && route.endsWith("/logout"))) {
    const status = route.endsWith("/login") ? 401 : 503;
    return new Response(JSON.stringify({ success: false, statusCode: status, message: "Synthetic failure", errorCode: status === 401 ? "AUTHENTICATION_ERROR" : "INTERNAL_SERVER_ERROR" }), { status, headers: { "content-type": "application/json" } });
  }
  const data = route.endsWith("/logout") ? null : responseUser;
  return new Response(JSON.stringify({ success: true, statusCode: 200, message: "OK", data }), { headers: { "content-type": "application/json" } });
};

try {
  const { AppRoutes } = await server.ssrLoadModule("/src/app/router/app-routes.tsx");
  const { ROUTES } = await server.ssrLoadModule("/src/shared/constants/routes.ts");
  const { USER_ROLES } = await server.ssrLoadModule("/src/shared/constants/account-values.ts");
  const { ROLE_DASHBOARD_ROUTES } = await server.ssrLoadModule("/src/shared/config/route-authorization.ts");
  const { decideAuthGuard, decideGuestGuard, decideRoleGuard } = await server.ssrLoadModule("/src/features/auth/guards/guard-decisions.ts");
  const { GuardView } = await server.ssrLoadModule("/src/features/auth/guards/guard-view.tsx");
  const { resolveAuthenticatedUser } = await server.ssrLoadModule("/src/features/auth/guards/guard-state.ts");
  const { validateIntendedRoute } = await server.ssrLoadModule("/src/features/auth/utils/intended-route.ts");
  const { store, resetAccountApiState } = await server.ssrLoadModule("/src/app/store/store.ts");
  const { currentUserApi } = await server.ssrLoadModule("/src/features/auth/api/current-user-api.ts");
  const lifecycle = await server.ssrLoadModule("/src/features/auth/session/auth-lifecycle.ts");
  const { accountCacheBoundary } = await server.ssrLoadModule("/src/shared/api/session/cache-boundary.ts");
  const { invalidateExternalAuthSession } = await server.ssrLoadModule("/src/shared/api/session/auth-session.ts");
  const { signIn } = await server.ssrLoadModule("/src/features/auth/services/login-service.ts");
  const { signOut } = await server.ssrLoadModule("/src/features/auth/services/logout-service.ts");
  const destinations = { STUDENT: "studentDashboard", STAFF: "staffDashboard", SUPER_ADMIN: "superAdminDashboard" };
  const roleState = role => resolveAuthenticatedUser({ status: "authenticated", generation: 1 }, { ...user, role }, true);
  const currentState = () => {
    const state = lifecycle.getAuthLifecycleState();
    return resolveAuthenticatedUser(state, currentUserApi.endpoints.currentUser.select()(store.getState()).data,
      state.status === "authenticated" && accountCacheBoundary.isCurrent(state.generation));
  };

  function assertRedirect(decision, to, state = null) {
    assert.equal(decision.action, "redirect");
    const element = GuardView({ decision });
    assert.equal(element.type, Navigate);
    assert.equal(element.props.to, to);
    assert.equal(element.props.replace, true);
    assert.deepEqual(element.props.state, state);
  }

  // These are pure navigation contract checks. Navigate's browser effect is not executed.
  await test("Navigation policy: both guest routes redirect every authenticated role using replace and clear history state", () => {
    for (const role of USER_ROLES) {
      for (const destination of ["login", "forgotPassword"]) {
        assertRedirect(decideGuestGuard(roleState(role), destination, { intendedDestination: destinations[role] }), ROLE_DASHBOARD_ROUTES[role]);
      }
    }
  });

  await test("Navigation policy: malformed and unauthorized intent falls back without redirect loops", () => {
    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    const invalid = [revoked.proxy, null, [], "https://external.example", { intendedDestination: "//external.example" },
      { intendedDestination: "javascript:alert(1)" }, { intendedDestination: "login" }, { intendedDestination: "forgotPassword" },
      { intendedDestination: "unauthorized" }, { intendedDestination: "/admin/dashboard" }, { intendedDestination: "studentDashboard", extra: true }];
    for (const role of USER_ROLES) {
      for (const state of invalid) {
        assert.equal(validateIntendedRoute(state, role), undefined);
        assertRedirect(decideGuestGuard(roleState(role), "login", state), ROLE_DASHBOARD_ROUTES[role]);
      }
      for (const other of USER_ROLES.filter(value => value !== role)) {
        assert.equal(validateIntendedRoute({ intendedDestination: destinations[other] }, role), undefined);
        assertRedirect(decideGuestGuard(roleState(role), "login", { intendedDestination: destinations[other] }), ROLE_DASHBOARD_ROUTES[role]);
      }
      assert.equal(decideAuthGuard(roleState(role), ROLE_DASHBOARD_ROUTES[role]).action, "outlet");
      assert.equal(decideRoleGuard(roleState(role), destinations[role], ROLE_DASHBOARD_ROUTES[role]).action, "outlet");
    }
  });

  await test("Navigation policy: anonymous direct entry captures only a registered identifier; confirmed logout clears intent", () => {
    const anonymous = { status: "unauthenticated" };
    const logout = { status: "unauthenticated", reason: "logout" };
    for (const role of USER_ROLES) {
      assertRedirect(decideAuthGuard(anonymous, ROLE_DASHBOARD_ROUTES[role]), ROUTES.login, { intendedDestination: destinations[role] });
      assertRedirect(decideAuthGuard(logout, ROLE_DASHBOARD_ROUTES[role]), ROUTES.login);
    }
    assertRedirect(decideAuthGuard(anonymous, "/student/unknown"), ROUTES.login);
    assert.equal(decideGuestGuard(anonymous, "login", null).action, "outlet");
  });

  await test("Route configuration: login and recovery are nested under guest guards while registration and landing remain public", () => {
    const routes = Children.toArray(AppRoutes().props.children);
    for (const [path, destination] of [[ROUTES.login, "login"], [ROUTES.forgotPassword, "forgotPassword"]]) {
      const route = routes.find(item => item.props.path === path);
      assert.equal(route.props.element.props.destination, destination);
      assert.ok(Children.toArray(route.props.children).some(child => child.props.index));
    }
    for (const path of [ROUTES.home, ROUTES.register]) {
      assert.equal(routes.find(item => item.props.path === path).props.children, undefined);
    }
  });

  // Static React rendering of the actual lazy route tree with a mocked HTTP backend.
  // It verifies rendered authorization boundaries, not actual browser history or effects.
  function renderRoute(pathname, state = null) {
    return new Promise((resolve, reject) => {
      const output = new PassThrough();
      const chunks = [];
      output.on("data", chunk => chunks.push(Buffer.from(chunk)));
      output.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      output.on("error", reject);
      const stream = renderToPipeableStream(h(Provider, { store },
        h(MotionConfig, { reducedMotion: "user" }, h(LazyMotion, { features: domAnimation, strict: true },
          h(MemoryRouter, { initialEntries: [{ pathname, state }] }, h(Suspense, { fallback: h("p", null, "Loading route") }, h(AppRoutes)))))), {
        onAllReady() { stream.pipe(output); },
        onShellError: reject,
        onError: reject,
      });
    });
  }

  await test("Rendering: session restoration holds guest pages until identity is confirmed, then hides both guest pages", async () => {
    assert.match(await renderRoute(ROUTES.login), /Checking your session/);
    assert.doesNotMatch(await renderRoute(ROUTES.login), /Email or mobile number/);
    assert.match(await renderRoute(ROUTES.forgotPassword), /Checking your session/);
    assert.equal(calls.length, 0);
    await lifecycle.initializeAuthentication();
    assert.equal(currentState().status, "authenticated");
    assertRedirect(decideGuestGuard(currentState(), "login", null), ROUTES.studentDashboard);
    assert.doesNotMatch(await renderRoute(ROUTES.login), /Welcome Back|Sign Out|You are signed in/);
    assert.doesNotMatch(await renderRoute(ROUTES.forgotPassword), /Online password recovery/);
    assert.match(await renderRoute(ROUTES.studentDashboard), /Student dashboard/);
    assert.equal(calls.length, 1);
  });

  await test("Rendering: successful logout redirects with no intended destination and renders the original form for guests", async () => {
    assert.equal(await signOut(), true);
    assert.equal(currentState().reason, "logout");
    assertRedirect(decideAuthGuard(currentState(), ROUTES.studentDashboard), ROUTES.login);
    assert.doesNotMatch(await renderRoute(ROUTES.studentDashboard), /Account overview|Sign Out/);
    const login = await renderRoute(ROUTES.login);
    assert.match(login, /Email or mobile number/);
    assert.match(login, /You have been signed out/);
    assert.match(login, /Show password/);
    assert.doesNotMatch(login, /You are signed in/);
    assert.match(await renderRoute(ROUTES.forgotPassword), /Online password recovery is not available yet/);
    const home = await renderRoute(ROUTES.home);
    assert.match(home, /href="\/login"/);
    assert.doesNotMatch(home, /href="\/(?:student|staff|admin)\/dashboard"/);
    assert.equal(calls.length, 2);
  });

  await test("Rendering and policy: actual login for all roles confirms identity then redirects to the permitted dashboard", async () => {
    for (const role of USER_ROLES) {
      responseUser = { ...user, role, id: "synthetic-" + role };
      const count = calls.length;
      assert.equal((await signIn(credentials)).success, true);
      assert.equal(currentState().user.role, role);
      assertRedirect(decideGuestGuard(currentState(), "login", { intendedDestination: destinations[role] }), ROLE_DASHBOARD_ROUTES[role]);
      assert.doesNotMatch(await renderRoute(ROUTES.login, { intendedDestination: destinations[role] }), /Welcome Back|Email or mobile number|Sign Out/);
      assert.doesNotMatch(await renderRoute(ROUTES.forgotPassword), /Online password recovery/);
      assert.match(await renderRoute(ROLE_DASHBOARD_ROUTES[role]), /Account overview/);
      for (const other of USER_ROLES.filter(value => value !== role)) {
        assert.doesNotMatch(await renderRoute(ROLE_DASHBOARD_ROUTES[other]), /Account overview|Sign Out/);
      }
      const home = await renderRoute(ROUTES.home);
      assert.ok(home.includes(`href="${ROLE_DASHBOARD_ROUTES[role]}"`));
      assert.doesNotMatch(home, /href="\/login"/);
      for (const other of USER_ROLES.filter(value => value !== role)) assert.ok(!home.includes(`href="${ROLE_DASHBOARD_ROUTES[other]}"`));
      assert.match(await renderRoute(ROUTES.register), /Online registration is not available yet/);
      assert.equal(calls.length, count + 2);
      assert.equal(await signOut(), true);
    }
  });

  await test("Rendering and policy: failed authentication remains on login with no current-user request or redirect", async () => {
    failLogin = true;
    const count = calls.length;
    const result = await signIn(credentials);
    assert.equal(result.success, false);
    assert.equal(currentState().status, "unauthenticated");
    assert.equal(decideGuestGuard(currentState(), "login", { intendedDestination: "studentDashboard" }).action, "outlet");
    assert.match(await renderRoute(ROUTES.login), /Email or mobile number/);
    assert.equal(calls.length, count + 1);
    assert.ok(calls.at(-1).endsWith("/login"));
    failLogin = false;
  });

  await test("Policy: the same login Outlet is retained through pending submission until identity confirmation", () => {
    const initial = GuardView({ decision: decideGuestGuard({ status: "unauthenticated" }, "login", null) });
    const pending = GuardView({ decision: decideGuestGuard({ status: "initializing", operation: "transition" }, "login", null) });
    assert.equal(pending.type, initial.type);
    assert.equal(pending.key, initial.key);
    assert.equal(decideGuestGuard({ status: "initializing", operation: "transition" }, "forgotPassword", null).action, "loading");
    assertRedirect(decideGuestGuard(roleState("STUDENT"), "login", null), ROUTES.studentDashboard);
  });

  await test("Rendering: uncertain logout retains recovery on protected and guest routes until explicit retry succeeds", async () => {
    responseUser = user;
    assert.equal((await signIn(credentials)).success, true);
    failLogout = true;
    assert.equal(await signOut(), false);
    assert.equal(currentState().operation, "logout");
    assert.equal(decideAuthGuard(currentState(), ROUTES.studentDashboard).action, "recovery");
    for (const path of [ROUTES.studentDashboard, ROUTES.login, ROUTES.forgotPassword]) {
      const markup = await renderRoute(path);
      assert.match(markup, /Retry Sign Out/);
      assert.doesNotMatch(markup, /Account overview|Email or mobile number|You have been signed out/);
    }
    failLogout = false;
    assert.equal(await signOut(), true);
    assertRedirect(decideAuthGuard(currentState(), ROUTES.studentDashboard), ROUTES.login);
    assert.match(await renderRoute(ROUTES.login), /You have been signed out/);
  });

  await test("Rendering and policy: external account replacement rechecks all routes and public dashboard links", async () => {
    responseUser = user;
    assert.equal((await signIn(credentials)).success, true);
    invalidateExternalAuthSession();
    const pending = await renderRoute(ROUTES.studentDashboard);
    assert.match(pending, /Updating your session/);
    assert.doesNotMatch(pending, /Account overview/);
    assert.match(await renderRoute(ROUTES.login), /Updating your session/);
    const generation = accountCacheBoundary.currentGeneration();
    accountCacheBoundary.reopen(generation);
    responseUser = { ...user, role: "STAFF", id: "synthetic-replacement", email: "staff@example.invalid" };
    assert.equal(await lifecycle.confirmCurrentUser(generation), true);
    assertRedirect(decideRoleGuard(currentState(), "studentDashboard", ROUTES.studentDashboard), ROUTES.unauthorized);
    assertRedirect(decideGuestGuard(currentState(), "login", { intendedDestination: "studentDashboard" }), ROUTES.staffDashboard);
    assert.doesNotMatch(await renderRoute(ROUTES.studentDashboard), /Account overview/);
    assert.match(await renderRoute(ROUTES.staffDashboard), /staff@example\.invalid/);
    const home = await renderRoute(ROUTES.home);
    assert.match(home, /href="\/staff\/dashboard"/);
    assert.doesNotMatch(home, /href="\/(?:student|admin)\/dashboard"/);
    resetAccountApiState();
  });
} finally {
  globalThis.fetch = originalFetch;
  await server.close();
}
