import {
    LocationType,
} from "../../../../../shared/constants/enums/index.js";

import {
    LGD_COUNTRY_CONFIG,
} from "../../constants/lgd.constants.js";

import {
    LOCATION_SOURCE,
} from "../../constants/location-source.constants.js";

import type {
    ILgdNormalizedLocation,
    ILgdProcessedDataset,
    ILgdDatasetStatistics,
} from "./lgd.types.js";

export class LgdProcessedValidator {
    private readonly expectedParentTypes: Partial<
        Record<LocationType, LocationType>
    > = {
        [LocationType.STATE]: LocationType.COUNTRY,

        [LocationType.DISTRICT]: LocationType.STATE,

        [LocationType.SUB_DISTRICT]:
            LocationType.DISTRICT,

        [LocationType.VILLAGE]:
            LocationType.SUB_DISTRICT,

        [LocationType.TOWN]:
            LocationType.SUB_DISTRICT,
    };

    public validate(
        dataset: ILgdProcessedDataset,
        expectedStateCode: string
    ): void {
        this.validateStateCode(
            dataset,
            expectedStateCode
        );

        const locationMap = this.createLocationMap(
            dataset.locations
        );

        this.validateStateIdentity(dataset);

        this.validateHierarchy(
            dataset.locations,
            locationMap
        );

        this.validateStatistics(dataset);
    }

    private validateStateCode(
        dataset: ILgdProcessedDataset,
        expectedStateCode: string
    ): void {
        const normalizedStateCode =
            expectedStateCode.trim();

        if (!/^[0-9]+$/.test(normalizedStateCode)) {
            throw new Error(
                `Invalid expected LGD state code: ${expectedStateCode}`
            );
        }

        if (
            dataset.stateCode !== normalizedStateCode
        ) {
            throw new Error(
                `LGD dataset state code mismatch: expected ${normalizedStateCode}, received ${dataset.stateCode}`
            );
        }
    }

    private createLocationMap(
        locations: ILgdNormalizedLocation[]
    ): Map<string, ILgdNormalizedLocation> {
        if (locations.length === 0) {
            throw new Error(
                "Processed LGD dataset contains no locations"
            );
        }

        const locationMap = new Map<
            string,
            ILgdNormalizedLocation
        >();

        for (const location of locations) {
            if (
                location.source !== LOCATION_SOURCE.LGD
            ) {
                throw new Error(
                    `Invalid location source for code ${location.code}`
                );
            }

            const key = this.createLocationKey(
                location.type,
                location.code
            );

            if (locationMap.has(key)) {
                throw new Error(
                    `Duplicate LGD location key: ${key}`
                );
            }

            locationMap.set(key, location);
        }

        return locationMap;
    }

    private validateStateIdentity(
        dataset: ILgdProcessedDataset
    ): void {
        const states = dataset.locations.filter(
            (location) =>
                location.type === LocationType.STATE
        );

        if (states.length !== 1) {
            throw new Error(
                `Expected exactly one state, received ${states.length}`
            );
        }

        const state = states[0];

        if (!state) {
            throw new Error(
                "State record is missing"
            );
        }

        if (state.code !== dataset.stateCode) {
            throw new Error(
                `State record code mismatch: expected ${dataset.stateCode}, received ${state.code}`
            );
        }

        if (
            this.normalizeName(state.name) !==
            this.normalizeName(dataset.stateName)
        ) {
            throw new Error(
                `State record name mismatch: expected ${dataset.stateName}, received ${state.name}`
            );
        }
    }

    private validateHierarchy(
        locations: ILgdNormalizedLocation[],
        locationMap: Map<
            string,
            ILgdNormalizedLocation
        >
    ): void {
        for (const location of locations) {
            const expectedParentType =
                this.expectedParentTypes[
                    location.type
                ];

            if (!expectedParentType) {
                throw new Error(
                    `Unsupported LGD location type: ${location.type}`
                );
            }

            if (
                location.parentType !==
                expectedParentType
            ) {
                throw new Error(
                    `Invalid parent type for ${location.type}:${location.code}. Expected ${expectedParentType}, received ${location.parentType}`
                );
            }

            if (
                location.type === LocationType.STATE
            ) {
                if (
                    location.parentCode !==
                    LGD_COUNTRY_CONFIG.CODE
                ) {
                    throw new Error(
                        `Invalid country parent for state ${location.code}: ${location.parentCode}`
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
                    `Missing parent ${parentKey} for ${location.type}:${location.code}`
                );
            }
        }
    }

    private validateStatistics(
        dataset: ILgdProcessedDataset
    ): void {
        const actual: ILgdDatasetStatistics = {
            states: 0,
            districts: 0,
            subDistricts: 0,
            villages: 0,
            towns: 0,
            total: dataset.locations.length,
        };

        for (const location of dataset.locations) {
            switch (location.type) {
                case LocationType.STATE:
                    actual.states++;
                    break;

                case LocationType.DISTRICT:
                    actual.districts++;
                    break;

                case LocationType.SUB_DISTRICT:
                    actual.subDistricts++;
                    break;

                case LocationType.VILLAGE:
                    actual.villages++;
                    break;

                case LocationType.TOWN:
                    actual.towns++;
                    break;

                default:
                    throw new Error(
                        `Unsupported LGD location type: ${location.type}`
                    );
            }
        }

        const keys = Object.keys(actual) as Array<
            keyof ILgdDatasetStatistics
        >;

        for (const key of keys) {
            if (
                dataset.statistics[key] !== actual[key]
            ) {
                throw new Error(
                    `LGD statistics mismatch for ${key}: expected ${actual[key]}, received ${dataset.statistics[key]}`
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

    private normalizeName(value: string): string {
        return value
            .normalize("NFC")
            .trim()
            .replace(/\s+/g, " ")
            .toLowerCase();
    }
}