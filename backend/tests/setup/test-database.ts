
import mongoose from "mongoose";

import { env } from "../../src/config/env.config.js";

import {
  connectDatabase,
  disconnectDatabase,
  isDatabaseConnected,
} from "../../src/infrastructure/database/mongodb/connection.js";

import { UserModel } from "../../src/modules/auth/infrastructure/models/user.model.js";

import { SessionModel } from "../../src/modules/auth/infrastructure/models/session.model.js";

const TEST_DATABASE_NAME = "driveflow_test";

// Validate environment before establishing a connection.

export const assertTestEnvironment = (): void => {
  if (env.NODE_ENV !== "test") {
    throw new Error(
      "Database testing is allowed only in the test environment",
    );
  }

  const databaseUrl = new URL(env.MONGODB_URI);

  if (
    databaseUrl.protocol !== "mongodb:" ||
    databaseUrl.hostname !== "127.0.0.1" ||
    databaseUrl.port !== "27017" ||
    databaseUrl.pathname !== `/${TEST_DATABASE_NAME}`
  ) {
    throw new Error(
      "Unsafe database URI: operation aborted",
    );
  }
};

// Validate the actual connected database.

export const assertTestDatabase = (): void => {
  assertTestEnvironment();

  if (!isDatabaseConnected()) {
    throw new Error(
      "Test database is not connected",
    );
  }

  if (
    mongoose.connection.name !== TEST_DATABASE_NAME
  ) {
    throw new Error(
      "Unsafe database connection: operation aborted",
    );
  }
};

// Establish the test database connection.

export const connectTestDatabase =
  async (): Promise<void> => {
    assertTestEnvironment();

    try {
      await connectDatabase();

      assertTestDatabase();

      // Ensure authentication indexes exist.

      await UserModel.createIndexes();

      await SessionModel.createIndexes();
    } catch (error) {
      await disconnectDatabase();

      throw error;
    }
  };

// Remove test documents without removing indexes.

export const clearTestDatabase =
  async (): Promise<void> => {
    assertTestDatabase();

    const collections =
      await mongoose.connection.db!
        .listCollections(
          {},
          { nameOnly: true },
        )
        .toArray();

    for (const collection of collections) {
      if (collection.name.startsWith("system.")) {
        continue;
      }

      await mongoose.connection.db!
        .collection(collection.name)
        .deleteMany({});
    }
  };

// Disconnect after completing integration tests.

export const disconnectTestDatabase =
  async (): Promise<void> => {
    await disconnectDatabase();
  };
