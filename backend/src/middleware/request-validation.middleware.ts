import type { RequestHandler } from "express";

import type {
  IRequestValidation,
} from "../shared/interfaces/request-validation.interface.js";

import type {
  IValidationError,
} from "../shared/interfaces/validation-error.interface.js";

import {
  ValidationError,
} from "../shared/errors/index.js";

import {
  ErrorMessage,
} from "../shared/constants/enums/index.js";

export const validateRequest = (
  schemas: IRequestValidation,
): RequestHandler => {
  return async (req, res, next): Promise<void> => {
    try {
      const errors: IValidationError[] = [];

      const validatedData: Record<string, unknown> = {};

      const sources = [
        "body",
        "params",
        "query",
      ] as const;

      for (const source of sources) {
        const schema = schemas[source];

        if (!schema) {
          continue;
        }

        const result = await schema.safeParseAsync(
          req[source],
        );

        if (!result.success) {
          for (const issue of result.error.issues) {
            errors.push({
              field: [source, ...issue.path]
                .map(String)
                .join("."),
              message: issue.message,
            });
          }

          continue;
        }

        validatedData[source] = result.data;
      }

      if (errors.length > 0) {
        throw new ValidationError(
          ErrorMessage.VALIDATION_FAILED,
          errors,
        );
      }

      res.locals.validatedData = validatedData;

      next();
    } catch (error) {
      next(error);
    }
  };
};