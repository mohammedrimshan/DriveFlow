import { resolve } from "node:path";
import ExcelJS from "exceljs";

import {
    LGD_DATASET_CONFIG,
    LGD_CATEGORY_EXCEL_CONFIG,
} from "../../constants/lgd.constants.js";

import { LgdVillageCategory } from "../../constants/lgd-village-category.enum.js";

import { lgdVillageCategoryRecordSchema } from "./lgd.schemas.js";

import type {
    ILgdVillageCategoryRecord,
    ILgdCategoryStatistics,
    ILgdCategoryDataset,
} from "./lgd.types.js";

export class LgdCategoryParser {
    constructor(
        private readonly rawDirectory: string = resolve(
            LGD_DATASET_CONFIG.RAW_DIRECTORY
        )
    ) { }

    async parse(): Promise<ILgdCategoryDataset> {
        const filePath = resolve(
            this.rawDirectory,
            LGD_DATASET_CONFIG.FILES.VILLAGE_CATEGORIES
        );

        const records = new Map<
            string,
            ILgdVillageCategoryRecord
        >();

        const statistics: ILgdCategoryStatistics = {
            totalRows: 0,
            uniqueRecords: 0,
            duplicateRows: 0,
            rural: 0,
            urban: 0,
            both: 0,
            unmapped: 0,
        };

        const workbookReader =
            new ExcelJS.stream.xlsx.WorkbookReader(
                filePath,
                {
                    worksheets: "emit",
                    sharedStrings: "cache",
                    styles: "ignore",
                    hyperlinks: "ignore",
                }
            );

        let worksheetFound = false;
        let headerValidated = false;

        for await (const worksheet of workbookReader) {
            const worksheetName = (
                worksheet as ExcelJS.stream.xlsx.WorksheetReader & {
                    name: string;
                }
            ).name;

            if (
                worksheetName !==
                LGD_CATEGORY_EXCEL_CONFIG.WORKSHEET_NAME
            ) {
                for await (const _row of worksheet) {
                    // Consume unrelated worksheet.
                }

                continue;
            }

            if (worksheetFound) {
                throw new Error(
                    "Duplicate LGD category worksheet"
                );
            }

            worksheetFound = true;

            for await (const row of worksheet) {
                if (
                    row.number ===
                    LGD_CATEGORY_EXCEL_CONFIG.HEADER_ROW
                ) {
                    this.validateHeaders(row);
                    headerValidated = true;
                    continue;
                }

                if (
                    row.number <
                    LGD_CATEGORY_EXCEL_CONFIG.DATA_START_ROW
                ) {
                    continue;
                }

                if (!headerValidated) {
                    throw new Error(
                        "LGD category headers were not validated"
                    );
                }

                if (!row.hasValues) {
                    continue;
                }

                statistics.totalRows++;

                const record = this.parseRow(row);

                const existing = records.get(
                    record.villageCode
                );

                if (existing) {
                    this.validateDuplicate(
                        existing,
                        record,
                        row.number
                    );

                    statistics.duplicateRows++;
                    continue;
                }

                records.set(record.villageCode, record);

                statistics.uniqueRecords++;

                this.incrementCategoryCount(
                    statistics,
                    record.category
                );
            }
        }

        if (!worksheetFound) {
            throw new Error(
                `LGD category worksheet not found: ${LGD_CATEGORY_EXCEL_CONFIG.WORKSHEET_NAME
                }`
            );
        }

        if (!headerValidated) {
            throw new Error(
                "LGD category header row not found"
            );
        }

        if (records.size === 0) {
            throw new Error(
                "LGD category dataset is empty"
            );
        }

        this.validateStatistics(statistics);

        return {
            records,
            statistics,
        };
    }

    private validateHeaders(row: ExcelJS.Row): void {
        const columns =
            LGD_CATEGORY_EXCEL_CONFIG.COLUMNS;

        const expectedHeaders: Record<number, string> = {
            [columns.STATE_CODE]: "State Code",
            [columns.STATE_NAME]: "State Name (In English)",
            [columns.DISTRICT_CODE]: "District Code",
            [columns.DISTRICT_NAME]:
                "District Name (In English)",
            [columns.SUB_DISTRICT_CODE]:
                "Sub-District Code",
            [columns.SUB_DISTRICT_NAME]:
                "Sub-District Name (In English)",
            [columns.VILLAGE_CODE]: "Village Code",
            [columns.VILLAGE_NAME]:
                "Village Name (In English)",
            [columns.VILLAGE_CATEGORY]:
                "Village Category",
        };

        for (const [column, expected] of Object.entries(
            expectedHeaders
        )) {
            const actual = row.getCell(Number(column)).value;

            if (
                typeof actual !== "string" ||
                this.normalizeName(actual) !==
                this.normalizeName(expected)
            ) {
                throw new Error(
                    `Invalid LGD category header at column ` +
                    `${column}: expected "${expected}", ` +
                    `received "${String(actual)}"`
                );
            }
        }
    }

    private parseRow(
        row: ExcelJS.Row
    ): ILgdVillageCategoryRecord {
        const columns =
            LGD_CATEGORY_EXCEL_CONFIG.COLUMNS;

        const result =
            lgdVillageCategoryRecordSchema.safeParse({
                stateCode: row.getCell(columns.STATE_CODE).value,
                stateName: row.getCell(columns.STATE_NAME).value,

                districtCode: row.getCell(
                    columns.DISTRICT_CODE
                ).value,

                districtName: row.getCell(
                    columns.DISTRICT_NAME
                ).value,

                subDistrictCode: row.getCell(
                    columns.SUB_DISTRICT_CODE
                ).value,

                subDistrictName: row.getCell(
                    columns.SUB_DISTRICT_NAME
                ).value,

                villageCode: row.getCell(
                    columns.VILLAGE_CODE
                ).value,

                villageName: row.getCell(
                    columns.VILLAGE_NAME
                ).value,

                category: row.getCell(
                    columns.VILLAGE_CATEGORY
                ).value,
            });

        if (!result.success) {
            const issues = result.error.issues
                .map(
                    (issue) =>
                        `${issue.path.join(".")}: ${issue.message}`
                )
                .join("; ");

            throw new Error(
                `Invalid LGD category record at Excel row ` +
                `${row.number}: ${issues}`
            );
        }

        return result.data;
    }

    private validateDuplicate(
        existing: ILgdVillageCategoryRecord,
        incoming: ILgdVillageCategoryRecord,
        rowNumber: number
    ): void {
        const hasConflict =
            existing.stateCode !== incoming.stateCode ||
            existing.districtCode !== incoming.districtCode ||
            existing.subDistrictCode !==
            incoming.subDistrictCode ||
            existing.category !== incoming.category ||
            this.normalizeName(existing.stateName) !==
            this.normalizeName(incoming.stateName) ||
            this.normalizeName(existing.districtName) !==
            this.normalizeName(incoming.districtName) ||
            this.normalizeName(existing.subDistrictName) !==
            this.normalizeName(incoming.subDistrictName) ||
            this.normalizeName(existing.villageName) !==
            this.normalizeName(incoming.villageName);

        if (hasConflict) {
            throw new Error(
                `Conflicting LGD category record for village ` +
                `${incoming.villageCode} at Excel row ${rowNumber}`
            );
        }
    }

    private incrementCategoryCount(
        statistics: ILgdCategoryStatistics,
        category: LgdVillageCategory
    ): void {
        switch (category) {
            case LgdVillageCategory.RURAL:
                statistics.rural++;
                break;

            case LgdVillageCategory.URBAN:
                statistics.urban++;
                break;

            case LgdVillageCategory.BOTH:
                statistics.both++;
                break;

            case LgdVillageCategory.UNMAPPED:
                statistics.unmapped++;
                break;

            default:
                throw new Error(
                    `Unsupported LGD village category: ${category}`
                );
        }
    }

    private validateStatistics(
        statistics: ILgdCategoryStatistics
    ): void {
        const categoryTotal =
            statistics.rural +
            statistics.urban +
            statistics.both +
            statistics.unmapped;

        if (categoryTotal !== statistics.uniqueRecords) {
            throw new Error(
                "LGD category statistics count mismatch"
            );
        }

        if (
            statistics.totalRows !==
            statistics.uniqueRecords +
            statistics.duplicateRows
        ) {
            throw new Error(
                "LGD category row count mismatch"
            );
        }
    }

    private normalizeName(value: string): string {
        return value
            .normalize("NFC")
            .trim()
            .replace(/\s+/g, " ")
            .toLowerCase();
    }
}