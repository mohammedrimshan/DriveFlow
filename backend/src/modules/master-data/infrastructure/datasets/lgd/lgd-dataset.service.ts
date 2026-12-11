import { LocationType } from "../../../../../shared/constants/enums/index.js";

import { LGD_COUNTRY_CONFIG } from "../../constants/lgd.constants.js";

import { LOCATION_SOURCE } from "../../constants/location-source.constants.js";

import { LgdCsvParser } from "./lgd-csv.parser.js";
import { LgdCategoryParser } from "./lgd-category.parser.js";
import { LgdDatasetValidator } from "./lgd-dataset.validator.js";
import { LgdLocalityClassifier } from "./lgd-locality.classifier.js";
import { LgdNormalizer } from "./lgd.normalizer.js";

import type {
    ILgdNormalizedLocation,
    ILgdDatasetStatistics,
    ILgdProcessedDataset,
} from "./lgd.types.js";

export class LgdDatasetService {
    constructor(
        private readonly csvParser = new LgdCsvParser(),
        private readonly categoryParser = new LgdCategoryParser(),
        private readonly validator = new LgdDatasetValidator(),
        private readonly classifier = new LgdLocalityClassifier(),
        private readonly normalizer = new LgdNormalizer()
    ) {}

    async prepareStateDataset(
        stateCode: string
    ): Promise<ILgdProcessedDataset> {
        const normalizedStateCode = stateCode.trim();

        if (!/^[0-9]+$/.test(normalizedStateCode)) {
            throw new Error(
                `Invalid LGD state code: ${stateCode}`
            );
        }

        // 1. Load geographical parent records
        const parentDataset =
            await this.csvParser.parseParentDataset();

        this.validator.validateParentDataset(parentDataset);

        // 2. Extract selected state and its parents
        const stateDataset =
            this.normalizer.extractStateDataset(
                parentDataset,
                [],
                normalizedStateCode
            );

        // 3. Load official locality classifications
        const categoryDataset =
            await this.categoryParser.parse();

        const categoryRecords = [
            ...categoryDataset.records.values(),
        ].filter(
            (record) =>
                record.stateCode === normalizedStateCode
        );

        // 4. Validate geographical relationships
        this.validator.validateCategoryDataset(
            parentDataset,
            categoryRecords,
            normalizedStateCode
        );

        // 5. Normalize geographical parents
        const parentLocations =
            this.normalizer.normalizeStateParents(
                stateDataset
            );

        // 6. Classify and normalize localities
        const localityLocations: ILgdNormalizedLocation[] = [];

        let unmappedRecords = 0;

        for (const record of categoryRecords) {
            const types =
                this.classifier.classifyRecord(record);

            if (types.length === 0) {
                unmappedRecords++;
                continue;
            }

            for (const type of types) {
                localityLocations.push(
                    this.normalizer.normalizeCategoryLocality(
                        record,
                        type
                    )
                );
            }
        }

        // Prevent incomplete state datasets
        if (unmappedRecords > 0) {
            throw new Error(
                `LGD state ${normalizedStateCode} contains ` +
                `${unmappedRecords} unmapped locality records`
            );
        }

        // 7. Combine normalized records
        const locations = [
            ...parentLocations,
            ...localityLocations,
        ];

        // 8. Validate final normalized hierarchy
        this.validateNormalizedLocations(
            locations,
            normalizedStateCode
        );

        // 9. Generate dataset statistics
        const statistics =
            this.calculateStatistics(locations);

        // 10. Return processed dataset
        return {
            stateCode: normalizedStateCode,
            stateName:
                stateDataset.state.state_name_english,
            generatedAt: new Date().toISOString(),
            statistics,
            locations,
        };
    }

    private calculateStatistics(
        locations: ILgdNormalizedLocation[]
    ): ILgdDatasetStatistics {
        const statistics: ILgdDatasetStatistics = {
            states: 0,
            districts: 0,
            subDistricts: 0,
            villages: 0,
            towns: 0,
            total: locations.length,
        };

        for (const location of locations) {
            switch (location.type) {
                case LocationType.STATE:
                    statistics.states++;
                    break;

                case LocationType.DISTRICT:
                    statistics.districts++;
                    break;

                case LocationType.SUB_DISTRICT:
                    statistics.subDistricts++;
                    break;

                case LocationType.VILLAGE:
                    statistics.villages++;
                    break;

                case LocationType.TOWN:
                    statistics.towns++;
                    break;

                default:
                    throw new Error(
                        `Unsupported LGD location type: ${location.type}`
                    );
            }
        }

        return statistics;
    }

    private validateNormalizedLocations(
        locations: ILgdNormalizedLocation[],
        stateCode: string
    ): void {
        if (locations.length === 0) {
            throw new Error(
                "Normalized LGD dataset is empty"
            );
        }

        const locationMap =
            new Map<string, ILgdNormalizedLocation>();

        const expectedParentTypes:
            Partial<Record<LocationType, LocationType>> = {
                [LocationType.STATE]:
                    LocationType.COUNTRY,

                [LocationType.DISTRICT]:
                    LocationType.STATE,

                [LocationType.SUB_DISTRICT]:
                    LocationType.DISTRICT,

                [LocationType.VILLAGE]:
                    LocationType.SUB_DISTRICT,

                [LocationType.TOWN]:
                    LocationType.SUB_DISTRICT,
            };

        for (const location of locations) {
            if (location.source !== LOCATION_SOURCE.LGD) {
                throw new Error(
                    `Invalid location source: ${location.source}`
                );
            }

            const key = this.createLocationKey(
                location.type,
                location.code
            );

            if (locationMap.has(key)) {
                throw new Error(
                    `Duplicate normalized location: ${key}`
                );
            }

            locationMap.set(key, location);
        }

        const states = locations.filter(
            (location) =>
                location.type === LocationType.STATE
        );

        if (
            states.length !== 1 ||
            states[0]?.code !== stateCode
        ) {
            throw new Error(
                `Invalid normalized state dataset: ${stateCode}`
            );
        }

        for (const location of locations) {
            const expectedParentType =
                expectedParentTypes[location.type];

            if (
                !expectedParentType ||
                location.parentType !== expectedParentType
            ) {
                throw new Error(
                    `Invalid parent type for ` +
                    `${location.type}:${location.code}`
                );
            }

            if (location.type === LocationType.STATE) {
                if (
                    location.parentCode !==
                    LGD_COUNTRY_CONFIG.CODE
                ) {
                    throw new Error(
                        `Invalid country parent for state ${location.code}`
                    );
                }

                continue;
            }

            const parentKey = this.createLocationKey(
                location.parentType,
                location.parentCode
            );

            if (!locationMap.has(parentKey)) {
                throw new Error(
                    `Missing normalized parent ${parentKey} ` +
                    `for ${location.type}:${location.code}`
                );
            }
        }
    }

    private createLocationKey(
        type: LocationType,
        code: string
    ): string {
        return `${LOCATION_SOURCE.LGD}:${type}:${code}`;
    }
}