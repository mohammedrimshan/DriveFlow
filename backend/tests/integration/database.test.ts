
import "../setup/integration-setup.js";

import mongoose from "mongoose";

import {
  describe,
  it,
  expect,
} from "vitest";

import {
  isDatabaseConnected,
} from "../../src/infrastructure/database/mongodb/connection.js";

import {
  assertTestEnvironment,
  assertTestDatabase,
  clearTestDatabase,
} from "../setup/test-database.js";

import { UserModel } from "../../src/modules/auth/infrastructure/models/user.model.js";

import { SessionModel } from "../../src/modules/auth/infrastructure/models/session.model.js";

describe("Test Database Integration", () => {
  it("should connect to MongoDB successfully", () => {
    expect(isDatabaseConnected()).toBe(true);

    expect(mongoose.connection.readyState).toBe(1);
  });

  it("should connect only to the test database", () => {
    expect(mongoose.connection.name).toBe(
      "driveflow_test",
    );
  });

  it("should pass the environment safety guard", () => {
    expect(() => {
      assertTestEnvironment();
    }).not.toThrow();
  });

  it("should pass the database safety guard", () => {
    expect(() => {
      assertTestDatabase();
    }).not.toThrow();
  });

  it("should have an empty users collection", async () => {
    const count =
      await UserModel.countDocuments();

    expect(count).toBe(0);
  });

  it("should have an empty sessions collection", async () => {
    const count =
      await SessionModel.countDocuments();

    expect(count).toBe(0);
  });

  it("should create and retrieve temporary test data", async () => {
    const collection =
      mongoose.connection.db!.collection(
        "test_records",
      );

    const result = await collection.insertOne({
      name: "DriveFlow Test Record",
      createdAt: new Date(),
    });

    const record = await collection.findOne({
      _id: result.insertedId,
    });

    expect(result.acknowledged).toBe(true);

    expect(record?.name).toBe(
      "DriveFlow Test Record",
    );
  });

  it("should automatically clean data between tests", async () => {
    const collection =
      mongoose.connection.db!.collection(
        "test_records",
      );

    expect(
      await collection.countDocuments(),
    ).toBe(0);
  });

  it("should remove documents during manual cleanup", async () => {
    const collection =
      mongoose.connection.db!.collection(
        "test_records",
      );

    await collection.insertOne({
      name: "Temporary Record",
    });

    expect(
      await collection.countDocuments(),
    ).toBe(1);

    await clearTestDatabase();

    expect(
      await collection.countDocuments(),
    ).toBe(0);
  });

  it("should preserve the unique email index", async () => {
    const indexes =
      await UserModel.collection.indexes();

    const emailIndex = indexes.find(
      (index) =>
        index.name === "uq_users_email" &&
        index.key.email === 1 &&
        index.unique === true,
    );

    expect(emailIndex?.partialFilterExpression).toEqual({ email: { $type: "string" } });
  });

  it("should preserve the session TTL index", async () => {
    const indexes =
      await SessionModel.collection.indexes();

    const ttlIndex = indexes.find(
      (index) =>
        index.key.expiresAt === 1 &&
        index.expireAfterSeconds === 0,
    );

    expect(ttlIndex).toBeDefined();
  });
});
