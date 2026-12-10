import type { Algorithm } from "jsonwebtoken";
import { env } from "./env.config.js";

const algorithm: Algorithm = "HS256";

export const JWT_CONFIG = {
  ALGORITHM: algorithm,

  ISSUER: env.JWT_ISSUER,

  AUDIENCE: env.JWT_AUDIENCE,

  ACCESS_TOKEN: {
    SECRET: env.JWT_ACCESS_SECRET,
    EXPIRES_IN: env.JWT_ACCESS_EXPIRES_IN_SECONDS,
  },

  REFRESH_TOKEN: {
    SECRET: env.JWT_REFRESH_SECRET,
    EXPIRES_IN: env.JWT_REFRESH_EXPIRES_IN_SECONDS,
  },
} as const;