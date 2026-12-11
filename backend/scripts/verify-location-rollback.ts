import mongoose from "mongoose";

import { randomUUID } from "node:crypto";

import {
  LocationModel,
} from "../src/modules/master-data/infrastructure/models/location.model.js";

import {
  LocationSeeder,
} from "../src/infrastructure/database/seeders/location.seeder.js";

import {
  LgdProcessedReader,
} from "../src/modules/master-data/infrastructure/datasets/lgd/lgd-processed.reader.js";

import {
  LOCATION_SOURCE,
} from "../src/modules/master-data/infrastructure/constants/location-source.constants.js";

import {
  LGD_INITIAL_STATE,
  LGD_COUNTRY_CONFIG,
} from "../src/modules/master-data/infrastructure/constants/lgd.constants.js";

import {
  LocationType,
} from "../src/shared/constants/enums/index.js";

const databaseName =
  `driveflow_rollback_test_${randomUUID().replace(/-/g, "")}`;

const mongoUri =
  "mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true";

async function main(): Promise<void> {
  try {
    await mongoose.connect(mongoUri, {
      dbName: databaseName,
    });

    if (
      mongoose.connection.name !== databaseName ||
      !databaseName.startsWith(
        "driveflow_rollback_test_",
      )
    ) {
      throw new Error(
        "Unsafe rollback test database",
      );
    }

    console.log(
      "Isolated database:",
      databaseName,
    );

    await LocationModel.createIndexes();

    const reader = new LgdProcessedReader();

    const dataset =
      await reader.readStateDataset(
        LGD_INITIAL_STATE.CODE,
      );

    const town = dataset.locations.find(
      (location) =>
        location.type === LocationType.TOWN,
    );

    if (!town) {
      throw new Error(
        "No town available for conflict test",
      );
    }

    const india = await LocationModel.create({
      source: LOCATION_SOURCE.FIRST_ORG,
      type: LocationType.COUNTRY,
      code: LGD_COUNTRY_CONFIG.CODE,
      name: LGD_COUNTRY_CONFIG.NAME,
      parentId: null,
      isActive: true,
    });

    // Deliberately assign an incorrect parent.
    // A town must reference a sub-district,
    // not a country.

    await LocationModel.create({
      source: LOCATION_SOURCE.LGD,
      type: LocationType.TOWN,
      code: town.code,
      name: town.name,
      parentId: india._id,
      isActive: true,
    });

    const before =
      await LocationModel.find({})
        .sort({ _id: 1 })
        .lean()
        .exec();

    if (before.length !== 2) {
      throw new Error(
        "Unexpected initial test database count",
      );
    }

    const seeder = new LocationSeeder(reader);

    let conflictDetected = false;

    try {
      await seeder.execute(
        LGD_INITIAL_STATE.CODE,
      );
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : String(error);

      const expectedMessage =
        `Existing location parent conflict: TOWN:${town.code}`;

      if (!message.includes(expectedMessage)) {
        throw error;
      }

      conflictDetected = true;

      console.log(
        "Expected conflict detected:",
        message,
      );
    }

    const after =
      await LocationModel.find({})
        .sort({ _id: 1 })
        .lean()
        .exec();

    const documentsUnchanged =
      JSON.stringify(before) ===
      JSON.stringify(after);

    const stateCount =
      await LocationModel.countDocuments({
        type: LocationType.STATE,
      });

    const districtCount =
      await LocationModel.countDocuments({
        type: LocationType.DISTRICT,
      });

    const subDistrictCount =
      await LocationModel.countDocuments({
        type: LocationType.SUB_DISTRICT,
      });

    const villageCount =
      await LocationModel.countDocuments({
        type: LocationType.VILLAGE,
      });

    const townCount =
      await LocationModel.countDocuments({
        type: LocationType.TOWN,
      });

    const passed =
      conflictDetected &&
      documentsUnchanged &&
      before.length === 2 &&
      after.length === 2 &&
      stateCount === 0 &&
      districtCount === 0 &&
      subDistrictCount === 0 &&
      villageCount === 0 &&
      townCount === 1;

    console.table({
      conflictDetected,
      documentsBefore: before.length,
      documentsAfter: after.length,
      documentsUnchanged,
      stateCount,
      districtCount,
      subDistrictCount,
      villageCount,
      townCount,
      passed,
    });

    if (!passed) {
      throw new Error(
        "Transaction rollback verification failed",
      );
    }

    console.log(
      "Transaction rollback: PASSED",
    );
  } catch (error: unknown) {
    console.error(
      "Rollback verification failed:",
      error instanceof Error
        ? error.message
        : String(error),
    );

    process.exitCode = 1;
  } finally {
    try {
      if (
        mongoose.connection.readyState === 1 &&
        mongoose.connection.name === databaseName &&
        databaseName.startsWith(
          "driveflow_rollback_test_",
        )
      ) {
        await mongoose.connection.dropDatabase();

        console.log(
          "Temporary test database removed",
        );
      }
    } catch (error: unknown) {
      console.error(
        "Test database cleanup failed:",
        error instanceof Error
          ? error.message
          : String(error),
      );

      process.exitCode = 1;
    } finally {
      await mongoose.disconnect();
    }
  }
}

void main();