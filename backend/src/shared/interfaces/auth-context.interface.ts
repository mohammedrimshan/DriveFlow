import type {
    UserRole,
    AccountStatus,
    VerificationStatus,
} from "../constants/enums/index.js";

export interface IAuthContext {
    userId: string;

    sessionId: string;

    securityVersion: number;

    role: UserRole;

    accountStatus: AccountStatus;

    verificationStatus: VerificationStatus;

    isEmailVerified: boolean;

    isPhoneVerified: boolean;
}
