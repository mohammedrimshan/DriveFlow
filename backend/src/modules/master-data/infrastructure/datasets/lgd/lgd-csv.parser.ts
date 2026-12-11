import { createReadStream } from "node:fs";
import { resolve } from "node:path";
import { parse } from "csv-parse";
import { z } from "zod";

import { LGD_DATASET_CONFIG } from "../../constants/lgd.constants.js";

import {
  lgdStateSchema,
  lgdDistrictSchema,
  lgdSubDistrictSchema,
} from "./lgd.schemas.js";

import type {
  ILgdStateRecord,
  ILgdDistrictRecord,
  ILgdSubDistrictRecord,
  ILgdParentDataset,
} from "./lgd.types.js";

export class LgdCsvParser {
  constructor(
    private readonly rawDirectory: string =
      resolve(LGD_DATASET_CONFIG.RAW_DIRECTORY)
  ) {}

  async parseStates(): Promise<ILgdStateRecord[]> {
    return this.parseFile(
      LGD_DATASET_CONFIG.FILES.STATES,
      lgdStateSchema
    );
  }

  async parseDistricts(): Promise<ILgdDistrictRecord[]> {
    return this.parseFile(
      LGD_DATASET_CONFIG.FILES.DISTRICTS,
      lgdDistrictSchema
    );
  }

  async parseSubDistricts(): Promise<ILgdSubDistrictRecord[]> {
    return this.parseFile(
      LGD_DATASET_CONFIG.FILES.SUB_DISTRICTS,
      lgdSubDistrictSchema
    );
  }

  async parseParentDataset(): Promise<ILgdParentDataset> {
    const states = await this.parseStates();
    const districts = await this.parseDistricts();
    const subDistricts = await this.parseSubDistricts();

    return {
      states,
      districts,
      subDistricts,
    };
  }

  private async parseFile<T>(
    fileName: string,
    schema: z.ZodType<T>
  ): Promise<T[]> {
    const filePath = resolve(this.rawDirectory, fileName);

    const records: T[] = [];

    let recordNumber = 0;

    const inputStream = createReadStream(filePath, {
      encoding: "utf8",
    });

    const parser = parse({
      columns: true,
      bom: true,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: false,
      cast: false,
    });

    inputStream.on("error", (error) => {
      parser.destroy(error);
    });

    inputStream.pipe(parser);

    try {
      for await (const record of parser) {
        recordNumber++;

        const result = schema.safeParse(record);

        if (!result.success) {
          const issues = result.error.issues
            .map(
              (issue) =>
                `${issue.path.join(".")}: ${issue.message}`
            )
            .join("; ");

          throw new Error(
            `Invalid LGD record in ${fileName} ` +
              `at record ${recordNumber}: ${issues}`
          );
        }

        records.push(result.data);
      }

      if (records.length === 0) {
        throw new Error(
          `LGD dataset is empty: ${fileName}`
        );
      }

      return records;
    } finally {
      inputStream.destroy();
      parser.destroy();
    }
  }
}