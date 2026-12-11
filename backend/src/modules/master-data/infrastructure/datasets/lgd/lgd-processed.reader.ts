import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import {
    LGD_DATASET_CONFIG,
} from "../../constants/lgd.constants.js";

import {
    lgdProcessedDatasetSchema,
} from "./lgd-processed.schemas.js";

import {
    LgdProcessedValidator,
} from "./lgd-processed.validator.js";

import type {
    ILgdProcessedDataset,
} from "./lgd.types.js";

export class LgdProcessedReader {
    constructor(
        private readonly processedDirectory: string =
            resolve(
                LGD_DATASET_CONFIG.PROCESSED_DIRECTORY
            ),

        private readonly validator: LgdProcessedValidator =
            new LgdProcessedValidator()
    ) {}

    public async readStateDataset(
        stateCode: string
    ): Promise<ILgdProcessedDataset> {
        const normalizedStateCode =
            this.validateStateCode(stateCode);

        const filePath = resolve(
            this.processedDirectory,
            `${normalizedStateCode}.json`
        );

        const content = await this.readDatasetFile(
            filePath
        );

        const rawDataset = this.parseJson(
            content,
            filePath
        );

        const result =
            lgdProcessedDatasetSchema.safeParse(
                rawDataset
            );

        if (!result.success) {
            const details = result.error.issues
                .slice(0, 5)
                .map((issue) => {
                    const path =
                        issue.path.join(".") || "root";

                    return `${path}: ${issue.message}`;
                })
                .join("; ");

            throw new Error(
                `Invalid processed LGD dataset for state ${normalizedStateCode}: ${details}`
            );
        }

        this.validator.validate(
            result.data,
            normalizedStateCode
        );

        return result.data;
    }

    private validateStateCode(
        stateCode: string
    ): string {
        const normalizedStateCode =
            stateCode.trim();

        if (
            !/^[0-9]+$/.test(normalizedStateCode) ||
            normalizedStateCode.length > 100
        ) {
            throw new Error(
                `Invalid LGD state code: ${stateCode}`
            );
        }

        return normalizedStateCode;
    }

    private async readDatasetFile(
        filePath: string
    ): Promise<string> {
        try {
            return await readFile(
                filePath,
                "utf8"
            );
        } catch (error: unknown) {
            const message =
                error instanceof Error
                    ? error.message
                    : String(error);

            throw new Error(
                `Unable to read processed LGD dataset: ${filePath}. ${message}`,
                { cause: error }
            );
        }
    }

    private parseJson(
        content: string,
        filePath: string
    ): unknown {
        try {
            return JSON.parse(content);
        } catch (error: unknown) {
            throw new Error(
                `Invalid JSON in processed LGD dataset: ${filePath}`,
                { cause: error }
            );
        }
    }
}
