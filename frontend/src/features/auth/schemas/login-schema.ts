import { z } from "zod";
import { VALIDATION } from "@/shared/constants/messages";

// Mirror the accepted formats in the backend Auth contract.
const indianMobile = /^(?:\+91(?: +| *- *)?)?[6-9](?:(?: +| *- *)?[0-9]){9}$/;
const email = z.email();

export function normalizeLoginIdentifier(input: string): { email: string } | { phone: string } | null {
  const value = input.trim();
  const normalizedEmail = value.toLowerCase();
  if (email.safeParse(normalizedEmail).success) return { email: normalizedEmail };
  if (/[^0-9+ -]/.test(input) || !indianMobile.test(value)) return null;
  const compact = value.replace(/[ -]/g, "");
  return { phone: compact.startsWith("+91") ? compact : `+91${compact}` };
}

export const loginSchema = z.object({
  identifier: z.string().min(1, VALIDATION.identifierRequired)
    .refine((input) => normalizeLoginIdentifier(input) !== null, VALIDATION.identifierInvalid),
  password: z.string().min(1, VALIDATION.passwordRequired)
    .refine((value) => new TextEncoder().encode(value).length <= 72, VALIDATION.passwordTooLong),
});

export type LoginValues = z.infer<typeof loginSchema>;
