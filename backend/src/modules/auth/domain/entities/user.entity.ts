import type {
  UserRole,
  AccountStatus,
  VerificationStatus,
} from "../../../../shared/constants/enums/index.js";

export interface IUser {
  id: string;

  email: string;
  phone: string | null;
  passwordHash: string;

  role: UserRole;
  accountStatus: AccountStatus;
  verificationStatus: VerificationStatus;

  isEmailVerified: boolean;
  isPhoneVerified: boolean;

  lastLoginAt: Date | null;

  createdAt: Date;
  updatedAt: Date;
}