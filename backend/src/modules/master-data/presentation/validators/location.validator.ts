import { z } from "zod";

import {
  ErrorMessage,
} from "../../../../shared/constants/enums/index.js";

// ==============================
// Reusable location ID schema
// ==============================

const locationIdSchema = z
  .string({
    error: ErrorMessage.INVALID_ID,
  })
  .regex(
    /^[a-fA-F0-9]{24}$/,
    ErrorMessage.INVALID_ID,
  );

// ==============================
// Countries query validation
// ==============================

export const getCountriesQuerySchema =
  z.strictObject({});

// ==============================
// States query validation
// ==============================

export const getStatesQuerySchema =
  z.strictObject({
    countryId: locationIdSchema,
  });

// ==============================
// Districts query validation
// ==============================

export const getDistrictsQuerySchema =
  z.strictObject({
    stateId: locationIdSchema,
  });

// ==============================
// Sub-districts query validation
// ==============================

export const getSubDistrictsQuerySchema =
  z.strictObject({
    districtId: locationIdSchema,
  });

// ==============================
// Villages query validation
// ==============================

export const getVillagesQuerySchema =
  z.strictObject({
    subDistrictId: locationIdSchema,
  });

// ==============================
// Towns query validation
// Provisional geographical hierarchy
// ==============================

export const getTownsQuerySchema =
  z.strictObject({
    subDistrictId: locationIdSchema,
  });