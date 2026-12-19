import { z } from "zod";

import {
  ErrorMessage,
} from "../../../../shared/constants/enums/index.js";
import { INDIAN_PINCODE_PATTERN } from "../../../../shared/validators/indian-pincode.validator.js";

// ==============================
// PIN code route validation
// ==============================

export const lookupPincodeParamsSchema =
  z.strictObject({
    pincode: z
      .string({
        error: ErrorMessage.INVALID_PINCODE,
      })
      .trim()
      .regex(
        INDIAN_PINCODE_PATTERN,
        ErrorMessage.INVALID_PINCODE,
      ),
  });
