import { z } from "zod";

import {
  ErrorMessage,
} from "../../../../shared/constants/enums/index.js";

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
        /^[1-9][0-9]{5}$/,
        ErrorMessage.INVALID_PINCODE,
      ),
  });