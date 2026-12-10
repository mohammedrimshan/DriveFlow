import { MasterDataModel } from "../../../modules/master-data/infrastructure/models/master-data.model.js";

import { MASTER_DATA_SEED } from "../../../modules/master-data/infrastructure/data/master-data.seed.js";

import { logger } from "../../logger/logger.js";

export interface IMasterDataSeedResult {
  total: number;
  inserted: number;
  skipped: number;
}

export class MasterDataSeeder {
  async execute(): Promise<IMasterDataSeedResult> {
    let inserted = 0;
    let skipped = 0;

    for (const data of MASTER_DATA_SEED) {
      const result = await MasterDataModel.updateOne(
        {
          type: data.type,
          code: data.code,
        },
        {
          $setOnInsert: {
            ...data,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        },
        {
          upsert: true,
          runValidators: true,
          timestamps: false,
          setDefaultsOnInsert: true,
        },
      ).exec();

      if (result.upsertedCount === 1) {
        inserted++;
      } else {
        skipped++;
      }
    }

    const result: IMasterDataSeedResult = {
      total: MASTER_DATA_SEED.length,
      inserted,
      skipped,
    };

    logger.info(
      "Master data seeding completed",
      result,
    );

    return result;
  }
}