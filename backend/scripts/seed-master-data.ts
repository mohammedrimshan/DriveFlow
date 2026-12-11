import "reflect-metadata";

import {
  connectDatabase,
  disconnectDatabase,
} from "../src/infrastructure/database/mongodb/connection.js";

import { MasterDataSeeder } from "../src/infrastructure/database/seeders/master-data.seeder.js";

import { MasterDataModel } from "../src/modules/master-data/infrastructure/models/master-data.model.js";

import { logger } from "../src/infrastructure/logger/logger.js";

async function main(): Promise<void> {
  try {
    await connectDatabase();

    await MasterDataModel.createIndexes();

    const seeder = new MasterDataSeeder();

    await seeder.execute();
  } catch (error) {
    logger.error("Master data seeding failed", {
      errorName:
        error instanceof Error
          ? error.name
          : "UnknownError",
    });

    process.exitCode = 1;
  } finally {
    try {
      await disconnectDatabase();
    } catch (error) {
      logger.error("Database disconnection failed", {
        errorName:
          error instanceof Error
            ? error.name
            : "UnknownError",
      });

      process.exitCode = 1;
    }
  }
}

void main();