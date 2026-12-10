import mongoose from "mongoose";

import { DATABASE_CONFIG } from "./database-config.js";

import { logger } from "../../logger/logger.js";

// MongoDB connection events

mongoose.connection.on("connected", () => {
  logger.info("MongoDB connected successfully");
});

mongoose.connection.on("disconnected", () => {
  logger.warn("MongoDB disconnected");
});

mongoose.connection.on("reconnected", () => {
  logger.info("MongoDB reconnected successfully");
});

mongoose.connection.on("error", (error: Error) => {
  logger.error("MongoDB connection error", {
    errorName: error.name,
  });
});

// Establish database connection

export const connectDatabase = async (): Promise<void> => {
  if (mongoose.connection.readyState === 1) {
    logger.debug("MongoDB is already connected");
    return;
  }

  try {
    logger.info("Connecting to MongoDB...");

    await mongoose.connect(
      DATABASE_CONFIG.uri,
      DATABASE_CONFIG.options,
    );
  } catch (error) {
    logger.error("Failed to connect to MongoDB", {
      errorName:
        error instanceof Error
          ? error.name
          : "UnknownError",
    });

    throw error;
  }
};

// Close database connection

export const disconnectDatabase = async (): Promise<void> => {
  if (mongoose.connection.readyState === 0) {
    return;
  }

  try {
    await mongoose.disconnect();

    logger.info("MongoDB connection closed successfully");
  } catch (error) {
    logger.error("Failed to disconnect MongoDB", {
      errorName:
        error instanceof Error
          ? error.name
          : "UnknownError",
    });

    throw error;
  }
};

// Check database connection status

export const isDatabaseConnected = (): boolean => {
  return mongoose.connection.readyState === 1;
};