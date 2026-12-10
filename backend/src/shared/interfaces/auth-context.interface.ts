import type {
    UserRole,
    AccountStatus,
    VerificationStatus,
} from "../constants/enums/index.js";

export interface IAuthContext {
    userId: string;

    sessionId: string;

    role: UserRole;

    accountStatus: AccountStatus;

    verificationStatus: VerificationStatus;

    isEmailVerified: boolean;

    isPhoneVerified: boolean;
}