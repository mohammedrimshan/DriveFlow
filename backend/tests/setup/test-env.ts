
import "reflect-metadata";

import { config } from "dotenv";
import { resolve } from "node:path";

const testEnvPath = resolve(
  process.cwd(),
  ".env.test",
);

const result = config({
  path: testEnvPath,
  override: true,
  quiet: true,
});

if (result.error || !result.parsed) {
  throw new Error(
    "Failed to load test environment configuration",
  );
}

const requiredVariables = [
  "NODE_ENV",
  "PORT",
  "API_PREFIX",
  "MONGODB_URI",
  "CLIENT_URL",
  "JWT_ACCESS_SECRET",
  "JWT_REFRESH_SECRET",
  "JWT_ACCESS_EXPIRES_IN_SECONDS",
  "JWT_REFRESH_EXPIRES_IN_SECONDS",
  "JWT_ISSUER",
  "JWT_AUDIENCE",
  "BCRYPT_SALT_ROUNDS",
] as const;

for (const variable of requiredVariables) {
  if (!result.parsed[variable]?.trim()) {
    throw new Error(
      `Missing test environment variable: ${variable}`,
    );
  }
}

if (process.env.NODE_ENV !== "test") {
  throw new Error(
    "Tests must run in the test environment",
  );
}

const databaseUri = process.env.MONGODB_URI;

if (!databaseUri) {
  throw new Error(
    "Test database URI is required",
  );
}

const databaseUrl = new URL(databaseUri);

if (
  databaseUrl.protocol !== "mongodb:" ||
  databaseUrl.hostname !== "127.0.0.1" ||
  databaseUrl.port !== "27017" ||
  databaseUrl.pathname !== "/driveflow_test"
) {
  throw new Error(
    "Unsafe database URI: tests must use the local driveflow_test database",
  );
}

// Prevent inherited Super Admin credentials
// from being used during automated tests.

delete process.env.SUPER_ADMIN_EMAIL;
delete process.env.SUPER_ADMIN_PASSWORD;
