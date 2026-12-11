import express, { type Express } from "express";
import helmet from "helmet";
import cors from "cors";
import compression from "compression";
import cookieParser from "cookie-parser";
import morgan from "morgan";

import { env } from "./config/env.config.js";
import { CORS_CONFIG } from "./config/cors.config.js";

import { logger } from "./infrastructure/logger/logger.js";

import { generalRateLimiter } from "./middleware/rate-limit.middleware.js";
import { csrfMiddleware } from "./middleware/csrf.middleware.js";
import { notFoundMiddleware } from "./middleware/not-found.middleware.js";
import { errorMiddleware } from "./middleware/error.middleware.js";

import healthRoutes from "./modules/health/presentation/routes/health.routes.js";
import authRoutes from "./modules/auth/presentation/routes/auth.routes.js";
import masterDataRoutes from "./modules/master-data/presentation/routes/master-data.routes.js";

const app: Express = express();

// Application settings

app.disable("x-powered-by");

// Security middleware

app.use(helmet());

app.use(cors(CORS_CONFIG));

// HTTP request logging

if (env.NODE_ENV !== "test") {
    app.use(
        morgan(":method :status :response-time ms", {
            stream: {
                write: (message: string): void => {
                    logger.info(message.trim());
                },
            },
        }),
    );
}

// General API rate limiting

app.use(env.API_PREFIX, generalRateLimiter);

// CSRF protection

app.use(env.API_PREFIX, csrfMiddleware);

// Response compression

app.use(compression());

// Request parsing

app.use(express.json({ limit: "1mb" }));

app.use(
    express.urlencoded({
        extended: true,
        limit: "1mb",
    }),
);

// Cookie parsing

app.use(cookieParser());

// API routes

app.use(`${env.API_PREFIX}/health`, healthRoutes);

app.use(`${env.API_PREFIX}/auth`, authRoutes);

app.use(
  `${env.API_PREFIX}/master-data`,
  masterDataRoutes,
);

// Route not found middleware

app.use(notFoundMiddleware);

// Global error handling middleware

app.use(errorMiddleware);

export default app;