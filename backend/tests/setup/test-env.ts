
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

// Optional OTP settings must come from the isolated test configuration rather than
// inherited development or production shell variables. Unrelated tests need no OTP graph.
const smsProvider = result.parsed.SMS_PROVIDER ?? "disabled";
const showSmsOtp = result.parsed.SMS_DEV_SHOW_OTP ?? "false";
if ((smsProvider !== "disabled" && smsProvider !== "fake") || showSmsOtp !== "false") {
  throw new Error("Unsafe SMS configuration for tests");
}
process.env.SMS_PROVIDER = smsProvider;
process.env.SMS_DEV_SHOW_OTP = "false";
process.env.STUDENT_SELF_REGISTRATION_ENABLED = result.parsed.STUDENT_SELF_REGISTRATION_ENABLED ?? "false";
// Use the isolated test configuration only; never inherit a deployment flag.
const coursesEnabled = result.parsed.COURSE_PACKAGES_ENABLED ?? "false";
if (coursesEnabled !== "false" && coursesEnabled !== "true") throw new Error("Invalid Course packages test configuration");
process.env.COURSE_PACKAGES_ENABLED = coursesEnabled;
const mobileEnabled = result.parsed.STUDENT_MOBILE_REGISTRATION_ENABLED ?? "false";
if (mobileEnabled !== "false") throw new Error("Mobile registration deployment flag must remain disabled during regression tests");
process.env.STUDENT_MOBILE_REGISTRATION_ENABLED = mobileEnabled;
if ((result.parsed.ADMISSION_PAYMENTS_ENABLED ?? "false") !== "false" || !["disabled", "fake"].includes(result.parsed.RECEIPT_STORAGE_PROVIDER ?? "disabled")) throw new Error("Unsafe admission test configuration");
process.env.ADMISSION_PAYMENTS_ENABLED = "false";
process.env.RECEIPT_STORAGE_PROVIDER = "disabled";
for (const variable of ["OTP_HASH_SECRET", "EMAIL_OTP_PROVIDER", "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM"] as const) {
  const value = result.parsed[variable];
  if (value === undefined) delete process.env[variable];
  else process.env[variable] = value;
}

if (process.env.EMAIL_OTP_PROVIDER && !["disabled", "fake"].includes(process.env.EMAIL_OTP_PROVIDER)) throw new Error("Unsafe email configuration for tests");

const databaseUri = process.env.MONGODB_URI;
if (databaseUri !== "mongodb://127.0.0.1:27017/driveflow_test?replicaSet=rs0&directConnection=true") {
  throw new Error("Unsafe database URI: isolated replica-set target required");
}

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
