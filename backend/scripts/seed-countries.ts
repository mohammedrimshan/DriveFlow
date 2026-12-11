
import "reflect-metadata";

import {
  connectDatabase,
  disconnectDatabase,
} from "../src/infrastructure/database/mongodb/connection.js";

import { CountrySeeder } from "../src/infrastructure/database/seeders/country.seeder.js";

import { LocationModel } from "../src/modules/master-data/infrastructure/models/location.model.js";

import { CountryService } from "../src/modules/master-data/infrastructure/services/country.service.js";

import { logger } from "../src/infrastructure/logger/logger.js";

async function main(): Promise<void> {
  try {
    await connectDatabase();

    await LocationModel.createIndexes();

    const countryService = new CountryService();

    const seeder = new CountrySeeder(countryService);

    const result = await seeder.execute();

    logger.info("Country seeding completed successfully", {
      total: result.total,
      inserted: result.inserted,
      skipped: result.skipped,
    });
  } catch (error) {
    logger.error("Country seeding failed", {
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
