import "reflect-metadata";

import {
  connectDatabase,
  disconnectDatabase,
} from "../src/infrastructure/database/mongodb/connection.js";

import {
  LocationSeeder,
} from "../src/infrastructure/database/seeders/location.seeder.js";

import {
  LocationModel,
} from "../src/modules/master-data/infrastructure/models/location.model.js";

import {
  LGD_INITIAL_STATE,
} from "../src/modules/master-data/infrastructure/constants/lgd.constants.js";

import {
  logger,
} from "../src/infrastructure/logger/logger.js";

async function main(): Promise<void> {
  const startedAt = Date.now();

  const stateCode = (
    process.argv[2] ?? LGD_INITIAL_STATE.CODE
  ).trim();

  if (
    !/^[0-9]+$/.test(stateCode) ||
    stateCode.length > 100
  ) {
    logger.error("Invalid LGD state code");

    process.exitCode = 1;
    return;
  }

  try {
    logger.info("Location seeding started", {
      stateCode,
    });

    await connectDatabase();

    await LocationModel.createIndexes();

    const seeder = new LocationSeeder();

    const result = await seeder.execute(
      stateCode,
    );

    logger.info(
      "Location seeding completed successfully",
      {
        stateCode: result.stateCode,
        stateName: result.stateName,
        total: result.total,
        inserted: result.inserted,
        skipped: result.skipped,
        durationMs: Date.now() - startedAt,
      },
    );

    console.table(result.levels);
  } catch (error: unknown) {
    logger.error("Location seeding failed", {
      stateCode,
      errorName:
        error instanceof Error
          ? error.name
          : "UnknownError",
    });

    process.exitCode = 1;
  } finally {
    try {
      await disconnectDatabase();
    } catch (error: unknown) {
      logger.error(
        "Database disconnection failed",
        {
          errorName:
            error instanceof Error
              ? error.name
              : "UnknownError",
        },
      );

      process.exitCode = 1;
    }
  }
}

void main();
