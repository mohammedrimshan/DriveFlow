import "reflect-metadata";

import { createServer } from "node:http";
import mongoose from "mongoose";
import { assertCoursePersistenceReady } from "./infrastructure/database/migrations/courses-migration-indexes.js";
import { assertAdmissionPersistenceReady } from "./infrastructure/database/migrations/admissions-migration-indexes.js";
import { assertMobileRegistrationReady } from "./infrastructure/database/migrations/students-v2-migration.js";
import { createApp } from "./app.js";

import { env } from "./config/env.config.js";

import { logger } from "./infrastructure/logger/logger.js";

import {
  registerDependencies,
} from "./di/register-dependencies.js";
import {
  connectDatabase,
  disconnectDatabase,
} from "./infrastructure/database/mongodb/connection.js";

const server = createServer();

const SHUTDOWN_TIMEOUT_MS = 10000;

let isShuttingDown = false;

// Graceful shutdown

const gracefulShutdown = async (
  reason: string,
  exitCode: number = 0,
): Promise<void> => {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;

  logger.info("Graceful shutdown initiated", {
    reason,
  });

  const forceShutdownTimer = setTimeout(() => {
    logger.error("Graceful shutdown timed out");

    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);

  forceShutdownTimer.unref();

  try {
    // Stop accepting new HTTP requests

    if (server.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) {
            reject(error);
            return;
          }

          resolve();
        });
      });
    }

    logger.info("HTTP server closed successfully");

    // Close database connection

    await disconnectDatabase();

    logger.info("Application shutdown completed");

    process.exitCode = exitCode;
  } catch (error) {
    logger.error("Application shutdown failed", {
      errorName:
        error instanceof Error
          ? error.name
          : "UnknownError",
    });

    process.exit(1);
  } finally {
    clearTimeout(forceShutdownTimer);
  }
};

// Handle process termination signals

process.on("SIGINT", () => {
  void gracefulShutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void gracefulShutdown("SIGTERM");
});

// Handle unhandled promise rejections

process.on("unhandledRejection", (reason: unknown) => {
  logger.error("Unhandled promise rejection", {
    errorName:
      reason instanceof Error
        ? reason.name
        : "UnknownError",
  });

  void gracefulShutdown("unhandledRejection", 1);
});

// Handle uncaught exceptions

process.on("uncaughtException", (error: Error) => {
  logger.error("Uncaught exception", {
    errorName: error.name,
  });

  process.exit(1);
});

// Handle HTTP server errors

server.on("error", (error: NodeJS.ErrnoException) => {
  logger.error("HTTP server error", {
    errorName: error.name,
    errorCode: error.code,
  });

  void gracefulShutdown("serverError", 1);
});

// Start application

const startServer = async (): Promise<void> => {
  try {
    registerDependencies();
    await connectDatabase();
    await assertCoursePersistenceReady(env.COURSE_PACKAGES_ENABLED, mongoose.connection.db);
    await assertMobileRegistrationReady(env.STUDENT_MOBILE_REGISTRATION_ENABLED, mongoose.connection.db);
    await assertAdmissionPersistenceReady(env.ADMISSION_PAYMENTS_ENABLED, mongoose.connection.db);
    server.on("request", createApp());

    if (isShuttingDown) {
      await disconnectDatabase();
      return;
    }

    server.listen(env.PORT, () => {
      logger.info("Server started successfully", {
        port: env.PORT,
        environment: env.NODE_ENV,
        apiPrefix: env.API_PREFIX,
      });
    });

  } catch (error) {
    logger.error("Failed to start server", {
      errorName:
        error instanceof Error
          ? error.name
          : "UnknownError",
    });

    await gracefulShutdown("STARTUP_FAILURE", 1);
  }
};

void startServer();
