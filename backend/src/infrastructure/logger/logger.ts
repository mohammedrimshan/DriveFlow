import winston from "winston";

import { env } from "../../config/env.config.js";

import {
  LogLevel,
} from "../../shared/constants/enums/index.js";

const { combine, timestamp, printf, colorize, json } =
  winston.format;

const isProduction = env.NODE_ENV === "production";

const developmentFormat = combine(
  timestamp({
    format: "YYYY-MM-DD HH:mm:ss",
  }),

  colorize(),

  printf(({ timestamp, level, message, ...metadata }) => {
    const details = Object.keys(metadata).length
      ? ` ${JSON.stringify(metadata)}`
      : "";

    return `[${timestamp}] [${level}]: ${message}${details}`;
  }),
);

const productionFormat = combine(
  timestamp(),
  json(),
);

export const logger = winston.createLogger({
  level: isProduction
    ? LogLevel.INFO
    : LogLevel.DEBUG,

  format: isProduction
    ? productionFormat
    : developmentFormat,

  defaultMeta: {
    service: "driveflow-backend",
  },

  transports: [
    new winston.transports.Console(),
  ],

  silent: env.NODE_ENV === "test",
});