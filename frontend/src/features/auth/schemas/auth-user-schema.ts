import { z } from "zod";
import { ACCOUNT_STATUSES, USER_ROLES, VERIFICATION_STATUSES } from "@/shared/constants/account-values";

export const authUserSchema = z.object({
  id: z.string().min(1),
  email: z.string().min(1).nullable(),
  phone: z.string().min(1).nullable(),
  role: z.enum(USER_ROLES),
  accountStatus: z.enum(ACCOUNT_STATUSES),
  verificationStatus: z.enum(VERIFICATION_STATUSES),
  isEmailVerified: z.boolean(),
  isPhoneVerified: z.boolean(),
  lastLoginAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type AuthUser = z.infer<typeof authUserSchema>;
