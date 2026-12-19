import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "vite";

const server = await createServer({ envDir: false, server: { middlewareMode: true, ws: false } });

try {
  const { ROUTES } = await server.ssrLoadModule("/src/shared/constants/routes.ts");
  const { USER_ROLES } = await server.ssrLoadModule("/src/shared/constants/account-values.ts");
  const { ROLE_DASHBOARD_ROUTES, ROUTE_POLICIES, isRouteId, canAccessRoute } =
    await server.ssrLoadModule("/src/shared/config/route-authorization.ts");
  const { validateIntendedRoute, resolveIntendedRoute } =
    await server.ssrLoadModule("/src/features/auth/utils/intended-route.ts");

  const expectedDestinations = {
    STUDENT: "studentDashboard",
    STAFF: "staffDashboard",
    SUPER_ADMIN: "superAdminDashboard",
  };
  const parentDestinations = { STUDENT: "student", STAFF: "staff", SUPER_ADMIN: "superAdmin" };

  await test("Central routes preserve public paths and provide the approved protected paths", () => {
    assert.deepEqual(ROUTES, {
      home: "/", login: "/login", register: "/students/register", forgotPassword: "/forgot-password",
      student: "/student", studentDashboard: "/student/dashboard",
      staff: "/staff", staffDashboard: "/staff/dashboard",
      superAdmin: "/admin", superAdminDashboard: "/admin/dashboard", unauthorized: "/unauthorized",
    });
    assert.deepEqual(Object.keys(ROUTE_POLICIES).sort(), Object.keys(ROUTES).sort());
  });

  await test("Every declared role maps exhaustively to its own distinct dashboard", () => {
    assert.deepEqual(Object.keys(ROLE_DASHBOARD_ROUTES).sort(), [...USER_ROLES].sort());
    assert.equal(new Set(Object.values(ROLE_DASHBOARD_ROUTES)).size, USER_ROLES.length);
    for (const role of USER_ROLES) assert.equal(ROLE_DASHBOARD_ROUTES[role], ROUTES[expectedDestinations[role]]);
  });

  await test("Every role and anonymous visitor is checked against all dashboard and parent routes", () => {
    for (const owner of USER_ROLES) {
      for (const destination of [expectedDestinations[owner], parentDestinations[owner]]) {
        for (const role of [...USER_ROLES, null]) {
          assert.equal(canAccessRoute(destination, role), role === owner, String(role) + " -> " + destination);
        }
      }
    }
  });

  await test("Public registration stays independent and guest-only routes require anonymous state", () => {
    for (const role of [...USER_ROLES, null]) {
      for (const destination of ["home", "register", "unauthorized"]) assert.equal(canAccessRoute(destination, role), true);
      for (const destination of ["login", "forgotPassword"]) assert.equal(canAccessRoute(destination, role), role === null);
    }
  });

  await test("Unregistered destinations and inherited object keys are denied", () => {
    for (const destination of [null, undefined, 1, {}, [], "unknown", "constructor", "__proto__", "toString", "/student/dashboard"]) {
      assert.equal(isRouteId(destination), false);
      for (const role of [...USER_ROLES, null]) assert.equal(canAccessRoute(destination, role), false);
    }
  });

  await test("Registered intended dashboard identifiers resolve for their authorized roles", () => {
    for (const role of USER_ROLES) {
      const state = { intendedDestination: expectedDestinations[role] };
      assert.equal(validateIntendedRoute(state, role), ROLE_DASHBOARD_ROUTES[role]);
      assert.equal(resolveIntendedRoute(state, role), ROLE_DASHBOARD_ROUTES[role]);
    }
  });

  await test("Every unauthorized dashboard identifier falls back to the authenticated role dashboard", () => {
    for (const role of USER_ROLES) {
      for (const other of USER_ROLES.filter(value => value !== role)) {
        const state = { intendedDestination: expectedDestinations[other] };
        assert.equal(validateIntendedRoute(state, role), undefined);
        assert.equal(resolveIntendedRoute(state, role), ROLE_DASHBOARD_ROUTES[role]);
      }
    }
  });

  await test("Public, guest, error and parent routes cannot be restored as protected destinations", () => {
    for (const role of USER_ROLES) {
      for (const destination of ["home", "register", "login", "forgotPassword", "unauthorized", ...Object.values(parentDestinations)]) {
        const state = { intendedDestination: destination };
        assert.equal(validateIntendedRoute(state, role), undefined);
        assert.equal(resolveIntendedRoute(state, role), ROLE_DASHBOARD_ROUTES[role]);
      }
    }
  });

  await test("Malformed navigation state, inherited properties and accessor values fail safely", () => {
    const malformed = [
      undefined, null, false, 1, "studentDashboard", [], {}, new Date(0),
      { from: "studentDashboard" }, { intendedDestination: null }, { intendedDestination: 1 },
      { intendedDestination: ["studentDashboard"] }, { intendedDestination: { path: "studentDashboard" } },
      { intendedDestination: "studentDashboard", redirect: "https://external.example" },
      Object.create({ intendedDestination: "studentDashboard" }),
      Object.defineProperty({}, "intendedDestination", { get() { assert.fail("Accessor must never execute"); } }),
    ];
    for (const role of USER_ROLES) {
      for (const state of malformed) {
        assert.equal(validateIntendedRoute(state, role), undefined);
        assert.equal(resolveIntendedRoute(state, role), ROLE_DASHBOARD_ROUTES[role]);
      }
    }
  });

  await test("Arbitrary URLs, encoded URLs and open-redirect attempts never become destinations", () => {
    const attempts = [
      "https://external.example", "//external.example", "\\\\external.example", "javascript:alert(1)",
      "data:text/html,hello", "/student/dashboard", "/../admin/dashboard", "studentDashboard?next=//external.example",
      "studentDashboard#fragment", "%2F%2Fexternal.example", "%252F%252Fexternal.example", " studentDashboard",
      "studentDashboard\n", "studentdashboard", "unknown", "constructor", "__proto__", "toString",
    ];
    for (const role of USER_ROLES) {
      for (const intendedDestination of attempts) {
        assert.equal(validateIntendedRoute({ intendedDestination }, role), undefined);
        assert.equal(resolveIntendedRoute({ intendedDestination }, role), ROLE_DASHBOARD_ROUTES[role]);
      }
    }
  });
} finally {
  await server.close();
}
