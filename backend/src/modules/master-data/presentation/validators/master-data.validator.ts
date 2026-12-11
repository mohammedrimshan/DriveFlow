import { z } from "zod";

import {
  MasterDataType,
  ErrorMessage,
} from "../../../../shared/constants/enums/index.js";

// ==============================
// Reusable field schemas
// ==============================

const masterDataTypeSchema = z.enum(
  MasterDataType,
  {
    error: ErrorMessage.INVALID_MASTER_DATA_TYPE,
  },
);

const masterDataIdSchema = z
  .string({
    error: ErrorMessage.INVALID_ID,
  })
  .regex(
    /^[a-fA-F0-9]{24}$/,
    ErrorMessage.INVALID_ID,
  );

const masterDataCodeSchema = z
  .string({
    error: ErrorMessage.INVALID_MASTER_DATA_CODE,
  })
  .trim()
  .toUpperCase()
  .min(1, ErrorMessage.INVALID_MASTER_DATA_CODE)
  .max(50, ErrorMessage.INVALID_MASTER_DATA_CODE)
  .regex(
    /^[A-Z0-9_-]+$/,
    ErrorMessage.INVALID_MASTER_DATA_CODE,
  );

const masterDataNameSchema = z
  .string({
    error: ErrorMessage.INVALID_FIELD_TYPE,
  })
  .trim()
  .min(1, ErrorMessage.VALIDATION_FAILED)
  .max(150, ErrorMessage.VALIDATION_FAILED);

const masterDataDescriptionSchema = z
  .string({
    error: ErrorMessage.INVALID_FIELD_TYPE,
  })
  .trim()
  .max(500, ErrorMessage.VALIDATION_FAILED)
  .nullable();

const masterDataSortOrderSchema = z
  .number({
    error: ErrorMessage.INVALID_SORT_ORDER,
  })
  .int(ErrorMessage.INVALID_SORT_ORDER)
  .min(0, ErrorMessage.INVALID_SORT_ORDER);

const masterDataStatusSchema = z.boolean({
  error: ErrorMessage.INVALID_FIELD_TYPE,
});

// ==============================
// Admin list query validation
// ==============================

export const getMasterDataListQuerySchema = z
  .strictObject({
    type: masterDataTypeSchema.optional(),

    isActive: z
      .enum(["true", "false"], {
        error: ErrorMessage.INVALID_FIELD_TYPE,
      })
      .transform((value) => value === "true")
      .optional(),

    search: z
      .string({
        error: ErrorMessage.INVALID_FIELD_TYPE,
      })
      .trim()
      .max(150, ErrorMessage.VALIDATION_FAILED)
      .optional(),
  });

// ==============================
// Create master data validation
// ==============================

export const createMasterDataBodySchema = z
  .strictObject({
    type: masterDataTypeSchema,

    code: masterDataCodeSchema,

    name: masterDataNameSchema,

    description:
      masterDataDescriptionSchema.optional(),

    sortOrder:
      masterDataSortOrderSchema.optional(),

    isActive:
      masterDataStatusSchema.optional(),
  });

// ==============================
// Update master data validation
// ==============================

export const updateMasterDataBodySchema = z
  .strictObject({
    name: masterDataNameSchema.optional(),

    description:
      masterDataDescriptionSchema.optional(),

    sortOrder:
      masterDataSortOrderSchema.optional(),
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    {
      message: ErrorMessage.INVALID_REQUEST,
    },
  );

// ==============================
// Update status validation
// ==============================

export const updateMasterDataStatusBodySchema =
  z.strictObject({
    isActive: masterDataStatusSchema,
  });

// ==============================
// Route parameter validation
// ==============================

export const masterDataIdParamsSchema = z
  .strictObject({
    id: masterDataIdSchema,
  });

  // ==============================
// Empty query validation
// ==============================

export const emptyQuerySchema =
  z.strictObject({});