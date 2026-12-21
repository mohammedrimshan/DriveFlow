import type { mongo } from "mongoose";

export const ACCEPTANCE_URI = "mongodb://127.0.0.1:27017/driveflow_acceptance?replicaSet=rs0&directConnection=true";
export const ACCEPTANCE_DATABASE = "driveflow_acceptance";
export const ACCEPTANCE_HOST = "127.0.0.1";
export const ACCEPTANCE_PORT = 5001;

export function assertAcceptanceSettings(settings: NodeJS.ProcessEnv): void {
  const required = {
    NODE_ENV: "test", MONGODB_URI: ACCEPTANCE_URI, PORT: String(ACCEPTANCE_PORT),
    DRIVEFLOW_ACCEPTANCE_HOST: ACCEPTANCE_HOST, DRIVEFLOW_ACCEPTANCE_AUTHORIZED: "yes",
    API_PREFIX: "/api/v1", CLIENT_URL: "http://127.0.0.1:5174",
    SMS_PROVIDER: "fake", SMS_DEV_SHOW_OTP: "false", EMAIL_OTP_PROVIDER: "fake", RECEIPT_STORAGE_PROVIDER: "fake",
    COURSE_PACKAGES_ENABLED: "true", STUDENT_MOBILE_REGISTRATION_ENABLED: "true",
    ADMISSION_PAYMENTS_ENABLED: "true", STUDENT_SELF_REGISTRATION_ENABLED: "false",
    TURNSTILE_ALLOWED_HOSTNAMES: ACCEPTANCE_HOST,
  };
  for (const [key, value] of Object.entries(required)) {
    if (settings[key] !== value) throw new Error(`Acceptance configuration rejected: ${key}`);
  }
}

export async function assertAcceptanceDatabase(db: mongo.Db | undefined, host: string, port: number): Promise<void> {
  if (!db || db.databaseName !== ACCEPTANCE_DATABASE || host !== ACCEPTANCE_HOST || port !== 27017) {
    throw new Error("Acceptance connection target rejected");
  }
  const hello = await db.command({ hello: 1 });
  if (hello.setName !== "rs0" || hello.isWritablePrimary !== true || hello.msg === "isdbgrid" ||
    !(hello.logicalSessionTimeoutMinutes > 0) || !(hello.maxWireVersion >= 17)) {
    throw new Error("Acceptance replica set rejected");
  }
}

export async function assertEmptyBootstrap(db: mongo.Db): Promise<void> {
  if (db.databaseName !== ACCEPTANCE_DATABASE) throw new Error("Acceptance bootstrap target rejected");
  const existing = await db.listCollections({}, { nameOnly: true }).toArray();
  if (existing.length !== 0) throw new Error("Acceptance bootstrap requires an empty database; existing state preserved");
}
