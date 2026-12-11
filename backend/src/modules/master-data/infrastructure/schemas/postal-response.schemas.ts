import { z } from "zod";

// ==============================
// Shared postal field schemas
// ==============================

const postalRequiredTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(200);

const postalNullableTextSchema = z
  .string()
  .trim()
  .max(200)
  .nullable()
  .transform((value) =>
    value === "" ? null : value,
  );

const postalPincodeSchema = z
  .string()
  .trim()
  .regex(/^[1-9][0-9]{5}$/);

// ==============================
// External post office schema
// ==============================

export const postalPostOfficeSchema = z.object({
  Name: postalRequiredTextSchema,

  BranchType: postalNullableTextSchema,

  DeliveryStatus: postalNullableTextSchema,

  District: postalRequiredTextSchema,

  Block: postalNullableTextSchema,

  State: postalRequiredTextSchema,

  Country: postalRequiredTextSchema,

  Pincode: postalPincodeSchema,
});

// ==============================
// Successful provider response
// ==============================

const postalSuccessResponseSchema = z.object({
  Message: postalRequiredTextSchema,

  Status: z.literal("Success"),

  PostOffice: z
    .array(postalPostOfficeSchema)
    .min(1),
});

// ==============================
// Error provider response
// ==============================

const postalErrorResponseSchema = z.object({
  Message: postalRequiredTextSchema,

  Status: z.literal("Error"),

  PostOffice: z.null(),
});

// ==============================
// External provider response
// ==============================

export const postalResponseSchema = z.tuple([
  z.discriminatedUnion("Status", [
    postalSuccessResponseSchema,
    postalErrorResponseSchema,
  ]),
]);

// ==============================
// Inferred provider types
// ==============================

export type IPostalProviderPostOffice =
  z.infer<typeof postalPostOfficeSchema>;

export type IPostalProviderResponse =
  z.infer<typeof postalResponseSchema>;