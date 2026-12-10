
import {
  describe,
  it,
  expect,
} from "vitest";

import { env } from "../../src/config/env.config.js";

describe("Test Environment Configuration", () => {
  it("should run in test mode", () => {
    expect(env.NODE_ENV).toBe("test");
  });

  it("should use the dedicated test port", () => {
    expect(env.PORT).toBe(5001);
  });

  it("should use the dedicated test database", () => {
    const databaseUrl = new URL(
      env.MONGODB_URI,
    );

    expect(databaseUrl.pathname).toBe(
      "/driveflow_test",
    );
  });

  it("should use the test JWT issuer", () => {
    expect(env.JWT_ISSUER).toBe(
      "driveflow-test-api",
    );
  });

  it("should use the test JWT audience", () => {
    expect(env.JWT_AUDIENCE).toBe(
      "driveflow-test-client",
    );
  });

  it("should use different JWT secrets", () => {
    expect(env.JWT_ACCESS_SECRET).not.toBe(
      env.JWT_REFRESH_SECRET,
    );
  });

  it("should use valid JWT secret lengths", () => {
    expect(env.JWT_ACCESS_SECRET).toMatch(
      /^[a-fA-F0-9]{128}$/,
    );

    expect(env.JWT_REFRESH_SECRET).toMatch(
      /^[a-fA-F0-9]{128}$/,
    );
  });

  it("should use test bcrypt salt rounds", () => {
    expect(env.BCRYPT_SALT_ROUNDS).toBe(10);
  });

  it("should not load Super Admin credentials", () => {
    expect(env.SUPER_ADMIN_EMAIL).toBeUndefined();

    expect(env.SUPER_ADMIN_PASSWORD).toBeUndefined();
  });
});
