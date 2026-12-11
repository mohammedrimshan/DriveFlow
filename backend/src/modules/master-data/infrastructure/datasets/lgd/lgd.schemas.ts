import { z } from "zod";
import { LgdVillageCategory } from "../../constants/lgd-village-category.enum.js";
// Shared field schemas

const lgdCodeSchema = z
  .union([
    z.string().trim().regex(/^[0-9]+$/),
    z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  ])
  .transform((value) => String(value));

const lgdNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(200);

const optionalTextSchema = z
  .union([z.string(), z.number(), z.null()])
  .optional()
  .transform((value) =>
    value == null ? "" : String(value).trim()
  );

const paginationNumberSchema = z
  .union([
    z.string().trim().regex(/^[0-9]+$/),
    z.number(),
  ])
  .transform(Number)
  .pipe(
    z.number()
      .int()
      .nonnegative()
      .max(Number.MAX_SAFE_INTEGER)
  );

// State CSV schema

export const lgdStateSchema = z.object({
  state_code: lgdCodeSchema,
  state_name_english: lgdNameSchema,
  state_name_local: optionalTextSchema,
  state_census2011_code: optionalTextSchema,
  state_or_ut: z.enum(["S", "U"]),
  last_updated: optionalTextSchema,
});

// District CSV schema

export const lgdDistrictSchema = z.object({
  state_code: lgdCodeSchema,
  state_name_english: lgdNameSchema,
  state_name_local: optionalTextSchema,
  state_census2011_code: optionalTextSchema,

  district_code: lgdCodeSchema,
  district_name_english: lgdNameSchema,
  district_name_local: optionalTextSchema,
  district_census2011_code: optionalTextSchema,
});

// Sub-district CSV schema

export const lgdSubDistrictSchema =
  lgdDistrictSchema.extend({
    subdistrict_code: lgdCodeSchema,
    subdistrict_name_english: lgdNameSchema,
    subdistrict_name_local: optionalTextSchema,
    subdistrict_census2011_code: optionalTextSchema,
    last_updated: optionalTextSchema,
  });

// Village API record schema

export const lgdVillageSchema = z.object({
  villageCode: lgdCodeSchema,
  villageNameEnglish: lgdNameSchema,
  villageNameLocal: optionalTextSchema,
  villageCensus2011Code: optionalTextSchema,

  subdistrictCode: lgdCodeSchema,
  subdistrictNameEnglish: lgdNameSchema,
  subdistrictNameLocal: optionalTextSchema,
  subdistrictCensus2011Code: optionalTextSchema,

  districtCode: lgdCodeSchema,
  districtNameEnglish: lgdNameSchema,
  districtNameLocal: optionalTextSchema,
  districtCensus2011Code: optionalTextSchema,

  stateCode: lgdCodeSchema,
  stateNameEnglish: lgdNameSchema,
  stateNameLocal: optionalTextSchema,
  stateCensus2011Code: optionalTextSchema,

  data_gov_update_date: optionalTextSchema,
});

// Village API response schema

export const lgdVillageApiResponseSchema = z
  .object({
    status: z.literal("ok"),
    total: paginationNumberSchema,
    count: paginationNumberSchema,
    offset: paginationNumberSchema,
    limit: paginationNumberSchema,
    records: z.array(lgdVillageSchema),
  })
  .superRefine((data, ctx) => {
    if (data.count !== data.records.length) {
      ctx.addIssue({
        code: "custom",
        path: ["count"],
        message: "Record count does not match response records",
      });
    }

    if (data.count > data.limit) {
      ctx.addIssue({
        code: "custom",
        path: ["count"],
        message: "Record count exceeds pagination limit",
      });
    }

    if (data.count > data.total) {
      ctx.addIssue({
        code: "custom",
        path: ["count"],
        message: "Record count exceeds total records",
      });
    }

    if (data.limit === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["limit"],
        message: "Pagination limit must be greater than zero",
      });
    }

    if (
      data.count > 0 &&
      data.offset + data.count > data.total
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["offset"],
        message: "Response records exceed dataset boundaries",
      });
    }
  });

  export const lgdVillageCategorySchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(z.enum(LgdVillageCategory));

export const lgdVillageCategoryRecordSchema = z.object({
  stateCode: lgdCodeSchema,
  stateName: lgdNameSchema,

  districtCode: lgdCodeSchema,
  districtName: lgdNameSchema,

  subDistrictCode: lgdCodeSchema,
  subDistrictName: lgdNameSchema,

  villageCode: lgdCodeSchema,
  villageName: lgdNameSchema,

  category: lgdVillageCategorySchema,
});