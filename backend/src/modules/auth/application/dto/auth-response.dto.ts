import type {
  UserRole,
  AccountStatus,
  VerificationStatus,
} from "../../../../shared/constants/enums/index.js";

export interface IAuthUserDTO {
  id: string;

  email: string | null;
  phone: string | null;

  role: UserRole;
  accountStatus: AccountStatus;
  verificationStatus: VerificationStatus;

  isEmailVerified: boolean;
  isPhoneVerified: boolean;

  lastLoginAt: Date | null;

  createdAt: Date;
  updatedAt: Date;
}

export interface IAuthTokensDTO {
  accessToken: string;
  refreshToken: string;
}

export interface IAuthResponseDTO {
  user: IAuthUserDTO;
  tokens: IAuthTokensDTO;
}
