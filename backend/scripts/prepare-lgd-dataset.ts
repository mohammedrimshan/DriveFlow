import { mkdir, writeFile, rename, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";

import {
    LGD_DATASET_CONFIG,
    LGD_INITIAL_STATE,
} from "../src/modules/master-data/infrastructure/constants/lgd.constants.js";

import { LgdDatasetService } from "../src/modules/master-data/infrastructure/datasets/lgd/lgd-dataset.service.js";

async function main(): Promise<void> {
    const stateCode =
        process.argv[2] ?? LGD_INITIAL_STATE.CODE;

    console.log("Starting LGD dataset preparation...");
    console.log("State code:", stateCode);

    const startedAt = Date.now();

    const datasetService = new LgdDatasetService();

    const dataset =
        await datasetService.prepareStateDataset(stateCode);

    const outputDirectory = resolve(
        LGD_DATASET_CONFIG.PROCESSED_DIRECTORY
    );

    await mkdir(outputDirectory, {
        recursive: true,
    });

    const outputPath = resolve(
        outputDirectory,
        `${dataset.stateCode}.json`
    );

    const temporaryPath =
        `${outputPath}.${randomUUID()}.tmp`;

    try {
        await writeFile(
            temporaryPath,
            JSON.stringify(dataset, null, 2) + "\n",
            {
                encoding: "utf8",
                flag: "wx",
            }
        );

        await rename(temporaryPath, outputPath);
    } finally {
        await rm(temporaryPath, {
            force: true,
        });
    }

    console.log("\nLGD dataset prepared successfully");

    console.log("State:", dataset.stateName);
    console.log("State code:", dataset.stateCode);
    console.log("Generated at:", dataset.generatedAt);

    console.table(dataset.statistics);

    console.log("Output file:", outputPath);

    console.log(
        "Execution duration:",
        `${((Date.now() - startedAt) / 1000).toFixed(3)}s`
    );
}

main().catch((error: unknown) => {
    console.error(
        "LGD dataset preparation failed:",
        error instanceof Error
            ? error.message
            : String(error)
    );

    process.exitCode = 1;
});