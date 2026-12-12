import { z } from "zod";
import { VALIDATION } from "@/shared/constants/messages";

// Mirror the accepted formats in the backend Auth contract.
const indianMobile = /^(?:\+91(?: +| *- *)?)?[6-9](?:(?: +| *- *)?[0-9]){9}$/;
const email = z.email();

export const loginSchema = z.object({
  identifier: z.string().min(1, VALIDATION.identifierRequired).refine((input) => {
    const value = input.trim();
    return email.safeParse(value.toLowerCase()).success ||
      (!/[^0-9+ -]/.test(input) && indianMobile.test(value));
  }, VALIDATION.identifierInvalid),
  password: z.string().min(1, VALIDATION.passwordRequired)
    .refine((value) => new TextEncoder().encode(value).length <= 72, VALIDATION.passwordTooLong),
});

export type LoginValues = z.infer<typeof loginSchema>;
