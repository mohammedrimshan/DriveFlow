import type { ZodType } from "zod";

export interface IRequestValidation {
  body?: ZodType;
  params?: ZodType;
  query?: ZodType;
}