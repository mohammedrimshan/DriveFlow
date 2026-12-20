import type { IUser } from "../entities/user.entity.js";
import type { AccountStatus } from "../../../../shared/constants/enums/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";

import type {
    IBaseRepository,
} from "../../../../shared/interfaces/base.repository.interface.js";

export type CreateUserData = Omit<
    IUser,
    "id" | "email" | "securityVersion" | "createdAt" | "updatedAt"
> & { email: string };

export interface IMobileStudentUserRepository extends Pick<IUserRepository, "findByVerifiedStudentPhone"> {
    createVerifiedMobileStudent(data: { phone: string; passwordHash: string }, context: ITransactionContext): Promise<IUser>;
}

export interface IUserRepository
    extends IBaseRepository<IUser, CreateUserData> {

    create(data: CreateUserData, context?: ITransactionContext): Promise<IUser>;

    // The caller must validate the restricted contact grant and create the profile in this transaction.
    createVerifiedSelfRegisteredStudent(
        data: { email: string; phone: string; passwordHash: string },
        context: ITransactionContext,
    ): Promise<IUser>;

    findById(id: string, context?: ITransactionContext): Promise<IUser | null>;

    findByEmail(email: string, context?: ITransactionContext): Promise<IUser | null>;

    findByVerifiedStudentPhone(phone: string, context?: ITransactionContext): Promise<IUser | null>;

    registrationContactsAvailable(email: string, phone: string, context: ITransactionContext): Promise<boolean>;

    updatePasswordHash(
        userId: string,
        currentPasswordHash: string,
        newPasswordHash: string,
        expectedSecurityVersion: number,
        context: ITransactionContext,
    ): Promise<boolean>;

    updateLastLogin(
        userId: string,
        lastLoginAt: Date,
        expectedSecurityVersion: number,
        context: ITransactionContext,
    ): Promise<boolean>;

    // The caller must consume verified replacement proof and revoke sessions in this transaction.
    replaceVerifiedStudentPhone(
        userId: string,
        currentPhone: string,
        verifiedPhone: string,
        expectedSecurityVersion: number,
        context: ITransactionContext,
    ): Promise<boolean>;

    setStudentAccountStatus(
        userId: string,
        currentStatus: AccountStatus,
        newStatus: AccountStatus,
        expectedSecurityVersion: number,
        context: ITransactionContext,
    ): Promise<boolean>;
}
