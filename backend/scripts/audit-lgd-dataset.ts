import { LgdCsvParser } from "../src/modules/master-data/infrastructure/datasets/lgd/lgd-csv.parser.js";

import { LgdCategoryParser } from "../src/modules/master-data/infrastructure/datasets/lgd/lgd-category.parser.js";

import { LgdDatasetValidator } from "../src/modules/master-data/infrastructure/datasets/lgd/lgd-dataset.validator.js";

import { LgdVillageCategory } from "../src/modules/master-data/infrastructure/constants/lgd-village-category.enum.js";

import type {
    ILgdVillageCategoryRecord,
} from "../src/modules/master-data/infrastructure/datasets/lgd/lgd.types.js";

interface IStateAudit {
    stateCode: string;
    stateName: string;
    totalRecords: number;
    rural: number;
    urban: number;
    both: number;
    unmapped: number;
    missingState: number;
    missingDistrict: number;
    missingSubDistrict: number;
    districtStateMismatch: number;
    subDistrictStateMismatch: number;
    subDistrictDistrictMismatch: number;
    stateNameMismatch: number;
    districtNameMismatch: number;
    subDistrictNameMismatch: number;
    affectedRecords: number;
    ready: boolean;
}

function normalizeName(value: string): string {
    return value
        .normalize("NFC")
        .trim()
        .replace(/\s+/g, " ")
        .toLowerCase();
}

function createStateAudit(
    stateCode: string,
    stateName: string
): IStateAudit {
    return {
        stateCode,
        stateName,
        totalRecords: 0,
        rural: 0,
        urban: 0,
        both: 0,
        unmapped: 0,
        missingState: 0,
        missingDistrict: 0,
        missingSubDistrict: 0,
        districtStateMismatch: 0,
        subDistrictStateMismatch: 0,
        subDistrictDistrictMismatch: 0,
        stateNameMismatch: 0,
        districtNameMismatch: 0,
        subDistrictNameMismatch: 0,
        affectedRecords: 0,
        ready: false,
    };
}

async function main(): Promise<void> {
    console.time("Audit duration");

    console.log("Loading LGD parent datasets...");

    const parentDataset =
        await new LgdCsvParser().parseParentDataset();

    new LgdDatasetValidator().validateParentDataset(
        parentDataset
    );

    console.log("Loading LGD category dataset...");

    const categoryDataset =
        await new LgdCategoryParser().parse();

    const states = new Map(
        parentDataset.states.map((record) => [
            record.state_code,
            record,
        ])
    );

    const districts = new Map(
        parentDataset.districts.map((record) => [
            record.district_code,
            record,
        ])
    );

    const subDistricts = new Map(
        parentDataset.subDistricts.map((record) => [
            record.subdistrict_code,
            record,
        ])
    );

    const audits = new Map<string, IStateAudit>();

    const recordsByState = new Map<
        string,
        ILgdVillageCategoryRecord[]
    >();

    for (const state of parentDataset.states) {
        audits.set(
            state.state_code,
            createStateAudit(
                state.state_code,
                state.state_name_english
            )
        );
    }

    for (const record of categoryDataset.records.values()) {
        let audit = audits.get(record.stateCode);

        if (!audit) {
            audit = createStateAudit(
                record.stateCode,
                record.stateName
            );

            audits.set(record.stateCode, audit);
        }

        const stateRecords =
            recordsByState.get(record.stateCode) ?? [];

        stateRecords.push(record);

        recordsByState.set(
            record.stateCode,
            stateRecords
        );

        audit.totalRecords++;

        let hasIssue = false;

        switch (record.category) {
            case LgdVillageCategory.RURAL:
                audit.rural++;
                break;

            case LgdVillageCategory.URBAN:
                audit.urban++;
                break;

            case LgdVillageCategory.BOTH:
                audit.both++;
                break;

            case LgdVillageCategory.UNMAPPED:
                audit.unmapped++;
                hasIssue = true;
                break;

            default:
                throw new Error(
                    `Unsupported category: ${record.category}`
                );
        }

        const state = states.get(record.stateCode);

        const district = districts.get(
            record.districtCode
        );

        const subDistrict = subDistricts.get(
            record.subDistrictCode
        );

        if (!state) {
            audit.missingState++;
            hasIssue = true;
        } else if (
            normalizeName(state.state_name_english) !==
            normalizeName(record.stateName)
        ) {
            audit.stateNameMismatch++;
            hasIssue = true;
        }

        if (!district) {
            audit.missingDistrict++;
            hasIssue = true;
        } else {
            if (
                district.state_code !== record.stateCode
            ) {
                audit.districtStateMismatch++;
                hasIssue = true;
            }

            if (
                normalizeName(
                    district.district_name_english
                ) !== normalizeName(record.districtName)
            ) {
                audit.districtNameMismatch++;
                hasIssue = true;
            }
        }

        if (!subDistrict) {
            audit.missingSubDistrict++;
            hasIssue = true;
        } else {
            if (
                subDistrict.state_code !== record.stateCode
            ) {
                audit.subDistrictStateMismatch++;
                hasIssue = true;
            }

            if (
                subDistrict.district_code !==
                record.districtCode
            ) {
                audit.subDistrictDistrictMismatch++;
                hasIssue = true;
            }

            if (
                normalizeName(
                    subDistrict.subdistrict_name_english
                ) !== normalizeName(record.subDistrictName)
            ) {
                audit.subDistrictNameMismatch++;
                hasIssue = true;
            }
        }

        if (hasIssue) {
            audit.affectedRecords++;
        }
    }

    const results = [...audits.values()].sort(
        (a, b) => a.stateName.localeCompare(b.stateName)
    );

    const validator = new LgdDatasetValidator();

    for (const audit of results) {
        if (
            audit.totalRecords === 0 ||
            audit.affectedRecords > 0
        ) {
            continue;
        }

        const records =
            recordsByState.get(audit.stateCode) ?? [];

        try {
            validator.validateCategoryDataset(
                parentDataset,
                records,
                audit.stateCode
            );

            audit.ready = true;
        } catch (error) {
            console.error(
                `Validation failed for ${audit.stateName}:`,
                error instanceof Error
                    ? error.message
                    : String(error)
            );
        }
    }

    console.log("\nState-wise readiness:");

    console.table(
        results.map((audit) => ({
            code: audit.stateCode,
            state: audit.stateName,
            records: audit.totalRecords,
            unmapped: audit.unmapped,
            affected: audit.affectedRecords,
            status: audit.ready
                ? "READY"
                : audit.totalRecords === 0
                    ? "NO_DATA"
                    : "BLOCKED",
        }))
    );

    console.log("\nHierarchy discrepancies:");

    console.table(
        results
            .filter((audit) => audit.affectedRecords > 0)
            .map((audit) => ({
                code: audit.stateCode,
                state: audit.stateName,
                missingState: audit.missingState,
                missingDistrict: audit.missingDistrict,
                missingSubDistrict: audit.missingSubDistrict,
                districtState: audit.districtStateMismatch,
                subDistrictState:
                    audit.subDistrictStateMismatch,
                subDistrictDistrict:
                    audit.subDistrictDistrictMismatch,
                stateName: audit.stateNameMismatch,
                districtName: audit.districtNameMismatch,
                subDistrictName:
                    audit.subDistrictNameMismatch,
            }))
    );

    const readyStates = results.filter(
        (audit) => audit.ready
    );

    const blockedStates = results.filter(
        (audit) =>
            !audit.ready && audit.totalRecords > 0
    );

    const noDataStates = results.filter(
        (audit) => audit.totalRecords === 0
    );

    console.log("\nNationwide audit summary:");

    console.table({
        totalStates: results.length,
        readyStates: readyStates.length,
        blockedStates: blockedStates.length,
        noDataStates: noDataStates.length,

        totalRecords: results.reduce(
            (sum, audit) => sum + audit.totalRecords,
            0
        ),

        affectedRecords: results.reduce(
            (sum, audit) => sum + audit.affectedRecords,
            0
        ),

        unmappedRecords: results.reduce(
            (sum, audit) => sum + audit.unmapped,
            0
        ),

        readyRecords: readyStates.reduce(
            (sum, audit) => sum + audit.totalRecords,
            0
        ),
    });

    console.log(
        "\nReady states:",
        readyStates.map((audit) => audit.stateName)
    );

    console.log(
        "\nBlocked states:",
        blockedStates.map((audit) => audit.stateName)
    );

    console.log(
        "\nStates without locality data:",
        noDataStates.map((audit) => audit.stateName)
    );

    console.timeEnd("Audit duration");
}

main().catch((error: unknown) => {
    console.error(
        "LGD dataset audit failed:",
        error instanceof Error
            ? error.message
            : String(error)
    );

    process.exitCode = 1;
});