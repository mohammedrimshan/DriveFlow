import type { ConnectOptions } from "mongoose";

import { env } from "../../../config/env.config.js";

const connectionOptions: ConnectOptions = {
  maxPoolSize: 10,

  minPoolSize: 2,

  serverSelectionTimeoutMS: 5000,

  socketTimeoutMS: 45000,

  connectTimeoutMS: 10000,

  autoIndex: env.NODE_ENV !== "production" && !env.STUDENT_MOBILE_REGISTRATION_ENABLED && !env.ADMISSION_PAYMENTS_ENABLED,

  autoCreate: env.NODE_ENV !== "production" && !env.STUDENT_MOBILE_REGISTRATION_ENABLED && !env.ADMISSION_PAYMENTS_ENABLED,
};

export const DATABASE_CONFIG = {
  uri: env.MONGODB_URI,

  options: connectionOptions,
} as const;
