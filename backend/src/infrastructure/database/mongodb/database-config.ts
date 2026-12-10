import type { ConnectOptions } from "mongoose";

import { env } from "../../../config/env.config.js";

const connectionOptions: ConnectOptions = {
  maxPoolSize: 10,

  minPoolSize: 2,

  serverSelectionTimeoutMS: 5000,

  socketTimeoutMS: 45000,

  connectTimeoutMS: 10000,

  autoIndex: env.NODE_ENV !== "production",

  autoCreate: env.NODE_ENV !== "production",
};

export const DATABASE_CONFIG = {
  uri: env.MONGODB_URI,

  options: connectionOptions,
} as const;