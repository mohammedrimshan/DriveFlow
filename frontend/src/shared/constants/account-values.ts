export const USER_ROLES = ["SUPER_ADMIN", "STAFF", "STUDENT"] as const;
export type UserRole = (typeof USER_ROLES)[number];
export const ACCOUNT_STATUSES = ["ACTIVE", "BLOCKED"] as const;
export const VERIFICATION_STATUSES = ["INCOMPLETE", "PENDING", "UNDER_REVIEW", "APPROVED", "REJECTED"] as const;
