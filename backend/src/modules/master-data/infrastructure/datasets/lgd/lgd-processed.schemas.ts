import { z } from "zod";

import {
    LocationType,
} from "../../../../../shared/constants/enums/index.js";

import {
    LOCATION_SOURCE,
} from "../../constants/location-source.constants.js";

const processedLocationCodeSchema = z
    .string()
    .trim()
    .regex(/^[0-9]+$/)
    .max(100);

const processedParentCodeSchema = z
    .string()
    .trim()
    .min(1)
    .max(100);

const processedLocationNameSchema = z
    .string()
    .trim()
    .min(1)
    .max(200);

const processedCountSchema = z
    .number()
    .int()
    .nonnegative()
    .max(Number.MAX_SAFE_INTEGER);

export const lgdProcessedLocationSchema = z.strictObject({
    type: z.enum([
        LocationType.STATE,
        LocationType.DISTRICT,
        LocationType.SUB_DISTRICT,
        LocationType.VILLAGE,
        LocationType.TOWN,
    ]),

    code: processedLocationCodeSchema,

    name: processedLocationNameSchema,

    parentCode: processedParentCodeSchema,

    parentType: z.enum([
        LocationType.COUNTRY,
        LocationType.STATE,
        LocationType.DISTRICT,
        LocationType.SUB_DISTRICT,
    ]),

    source: z.literal(LOCATION_SOURCE.LGD),
});

export const lgdProcessedStatisticsSchema = z.strictObject({
    states: processedCountSchema,

    districts: processedCountSchema,

    subDistricts: processedCountSchema,

    villages: processedCountSchema,

    towns: processedCountSchema,

    total: processedCountSchema,
});

export const lgdProcessedDatasetSchema = z.strictObject({
    stateCode: processedLocationCodeSchema,

    stateName: processedLocationNameSchema,

    generatedAt: z.iso.datetime(),

    statistics: lgdProcessedStatisticsSchema,

    locations: z
        .array(lgdProcessedLocationSchema)
        .min(1),
});
