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
let responseUser = user;
const calls = [];
globalThis.fetch = async request => {
  const route = new URL(request.url).pathname;
  calls.push(route);
  const data = route.endsWith("/logout") ? null : responseUser;
  return new Response(JSON.stringify({ success: true, statusCode: 200, message: "OK", data }), { headers: { "content-type": "application/json" } });
};

try {
  const { AppRoutes } = await server.ssrLoadModule("/src/app/router/app-routes.tsx");
  const { ROUTES } = await server.ssrLoadModule("/src/shared/constants/routes.ts");
  const { USER_ROLES, VERIFICATION_STATUSES } = await server.ssrLoadModule("/src/shared/constants/account-values.ts");
  const { ROLE_DASHBOARD_ROUTES } = await server.ssrLoadModule("/src/shared/config/route-authorization.ts");
  const { DASHBOARD_NAVIGATION } = await server.ssrLoadModule("/src/app/layouts/dashboard-navigation.ts");
  const { store, runAccountCacheTransition, resetAccountApiState } = await server.ssrLoadModule("/src/app/store/store.ts");
  const lifecycle = await server.ssrLoadModule("/src/features/auth/session/auth-lifecycle.ts");
  const { accountCacheBoundary } = await server.ssrLoadModule("/src/shared/api/session/cache-boundary.ts");
  const { authSession, invalidateExternalAuthSession } = await server.ssrLoadModule("/src/shared/api/session/auth-session.ts");
  const { signOut } = await server.ssrLoadModule("/src/features/auth/services/logout-service.ts");

  // Render the real application route tree, including lazy route components and nested Outlets.
  // Static React rendering does not execute Navigate, focus or drawer interaction effects.
  function renderRoute(path) {
    return new Promise((resolve, reject) => {
      const output = new PassThrough();
      const chunks = [];
      output.on("data", chunk => chunks.push(Buffer.from(chunk)));
      output.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      output.on("error", reject);
      const stream = renderToPipeableStream(h(Provider, { store },
        h(MotionConfig, { reducedMotion: "user" }, h(LazyMotion, { features: domAnimation, strict: true },
          h(MemoryRouter, { initialEntries: [path] }, h(Suspense, { fallback: h("p", null, "Loading route") }, h(AppRoutes)))))), {
        onAllReady() { stream.pipe(output); },
        onShellError: reject,
        onError: reject,
      });
    });
  }

  async function confirmAccount(nextUser) {
    responseUser = nextUser;
    await runAccountCacheTransition(async () => {}, "authenticated");
    assert.equal(await lifecycle.confirmCurrentUser(accountCacheBoundary.currentGeneration()), true);
  }

  await test("Route configuration: each role parent has an index replace redirect and a nested dashboard", () => {
    const parents = { STUDENT: ROUTES.student, STAFF: ROUTES.staff, SUPER_ADMIN: ROUTES.superAdmin };
    const root = Children.toArray(AppRoutes().props.children);
    const protectedGroup = root.find(route => route.props.path === undefined);
    const groups = Children.toArray(protectedGroup.props.children);
    for (const role of USER_ROLES) {
      const group = groups.find(route => route.props.path === parents[role]);
      assert.ok(group);
      const layout = Children.toArray(group.props.children).find(route => route.props.path === undefined);
      const children = Children.toArray(layout.props.children);
      const index = children.find(route => route.props.index);
      assert.equal(index.props.element.type, Navigate);
      assert.equal(index.props.element.props.to, ROLE_DASHBOARD_ROUTES[role]);
      assert.equal(index.props.element.props.replace, true);
      assert.ok(children.some(route => route.props.path === ROLE_DASHBOARD_ROUTES[role]));
    }
  });

  await test("Navigation configuration: only the current role's registered dashboard is linked", () => {
    assert.deepEqual(Object.keys(DASHBOARD_NAVIGATION).sort(), [...USER_ROLES].sort());
    for (const role of USER_ROLES) {
      const config = DASHBOARD_NAVIGATION[role];
      assert.equal(config.role, role);
      assert.deepEqual(config.links.map(link => link.to), [ROLE_DASHBOARD_ROUTES[role]]);
    }
  });

  await test("Rendering: protected route initialization withholds dashboard content and public registration remains available", async () => {
    const markup = await renderRoute(ROUTES.studentDashboard);
    assert.match(markup, /Checking your session/);
    assert.doesNotMatch(markup, /Account overview/);
    assert.match(await renderRoute(ROUTES.register), /Online registration is not available yet/);
    assert.match(await renderRoute(ROUTES.forgotPassword), /Checking your session/);
    assert.equal(calls.length, 0);
  });

  await test("Rendering: anonymous users cannot render any dashboard and still receive the original login form", async () => {
    lifecycle.finishUnauthenticated();
    for (const path of Object.values(ROLE_DASHBOARD_ROUTES)) {
      assert.doesNotMatch(await renderRoute(path), /Account overview|Sign Out/);
    }
    const login = await renderRoute(ROUTES.login);
    assert.match(login, /Welcome Back/);
    assert.match(login, /Email or mobile number/);
    assert.match(await renderRoute(ROUTES.forgotPassword), /Online password recovery is not available yet/);
    assert.equal(calls.length, 0);
  });

  await test("Rendering: Student dashboard has accessible shell, real identifier and active navigation", async () => {
    await confirmAccount(user);
    const markup = await renderRoute(ROUTES.studentDashboard);
    assert.match(markup, /<h1[^>]*>Student dashboard<\/h1>/);
    assert.match(markup, /student@example\.invalid/);
    assert.match(markup, /Account overview/);
    assert.match(markup, /Incomplete/);
    assert.match(markup, /aria-label="Dashboard navigation"/);
    assert.match(markup, /aria-label="Open dashboard navigation"/);
    assert.match(markup, /aria-current="page"/);
    assert.match(markup, /Skip to content/);
    assert.match(markup, /id="dashboard-content"/);
    assert.match(markup, /Sign Out/);
    assert.doesNotMatch(markup, /href="\/staff\/dashboard"|href="\/admin\/dashboard"/);
    assert.equal(calls.length, 1);
    const login = await renderRoute(ROUTES.login);
    assert.doesNotMatch(login, /You are signed in|Email or mobile number|Sign Out|Account overview/);
    assert.equal(calls.length, 1);
  });

  await test("Rendering: every role can render only its own dashboard, with safe unauthorized return link", async () => {
    for (const role of USER_ROLES) {
      await confirmAccount({ ...user, role, id: "synthetic-" + role, email: role.toLowerCase() + "@example.invalid" });
      const count = calls.length;
      for (const target of USER_ROLES) {
        const markup = await renderRoute(ROLE_DASHBOARD_ROUTES[target]);
        if (role === target) {
          assert.ok(markup.includes(DASHBOARD_NAVIGATION[role].title));
          assert.match(markup, /Account overview/);
          assert.match(markup, /Sign Out/);
        } else assert.doesNotMatch(markup, /Account overview|Sign Out/);
      }
      const unauthorized = await renderRoute(ROUTES.unauthorized);
      assert.match(unauthorized, /Access denied/);
      assert.ok(unauthorized.includes(`href="${ROLE_DASHBOARD_ROUTES[role]}"`));
      assert.equal(calls.length, count);
    }
  });

  await test("Rendering: all five Student verification statuses remain accessible and actual phone is used when email is null", async () => {
    const labels = { INCOMPLETE: "Incomplete", PENDING: "Pending", UNDER_REVIEW: "Under review", APPROVED: "Approved", REJECTED: "Rejected" };
    for (const verificationStatus of VERIFICATION_STATUSES) {
      await confirmAccount({ ...user, email: null, phone: "+919876543210", verificationStatus });
      const count = calls.length;
      const markup = await renderRoute(ROUTES.studentDashboard);
      assert.match(markup, /Student dashboard/);
      assert.ok(markup.includes(labels[verificationStatus]));
      assert.match(markup, /\+919876543210/);
      assert.doesNotMatch(markup, /student@example\.invalid/);
      assert.equal(calls.length, count);
    }
  });

  await test("Rendering: ordinary refresh preserves the authenticated generation and dashboard identity", async () => {
    const lifecycleBefore = lifecycle.getAuthLifecycleState();
    const snapshot = authSession.capture().snapshot;
    assert.ok(snapshot);
    const count = calls.length;
    const before = await renderRoute(ROUTES.studentDashboard);
    await authSession.refresh(snapshot);
    assert.equal(lifecycle.getAuthLifecycleState(), lifecycleBefore);
    assert.equal(await renderRoute(ROUTES.studentDashboard), before);
    assert.equal(calls.length, count + 1);
    assert.ok(calls.at(-1).endsWith("/refresh"));
  });

  await test("Rendering: replacement generation withholds old account then renders its new identity", async () => {
    const previous = lifecycle.getAuthLifecycleState().generation;
    invalidateExternalAuthSession();
    const pending = await renderRoute(ROUTES.studentDashboard);
    assert.doesNotMatch(pending, /Account overview|\+919876543210/);
    assert.match(pending, /Updating your session/);
    assert.match(await renderRoute(ROUTES.register), /Online registration is not available yet/);
    const generation = accountCacheBoundary.currentGeneration();
    assert.notEqual(generation, previous);
    accountCacheBoundary.reopen(generation);
    responseUser = { ...user, id: "synthetic-replacement", email: "replacement@example.invalid" };
    assert.equal(await lifecycle.confirmCurrentUser(generation), true);
    assert.equal(lifecycle.getAuthLifecycleState().generation, generation);
    const markup = await renderRoute(ROUTES.studentDashboard);
    assert.match(markup, /replacement@example\.invalid/);
    assert.doesNotMatch(markup, /\+919876543210/);
  });

  await test("Rendering: unknown nested routes preserve role separation and logout withholds the shell", async () => {
    assert.match(await renderRoute("/student/unknown"), /Page not found/);
    assert.doesNotMatch(await renderRoute("/staff/unknown"), /Account overview|Sign Out/);
    const count = calls.length;
    assert.equal(await signOut(), true);
    assert.ok(calls.at(-1).endsWith("/logout"));
    assert.equal(calls.length, count + 1);
    assert.doesNotMatch(await renderRoute(ROUTES.studentDashboard), /Account overview|Sign Out/);
    assert.equal(calls.length, count + 1);
    resetAccountApiState();
  });
} finally {
  globalThis.fetch = originalFetch;
  await server.close();
}
