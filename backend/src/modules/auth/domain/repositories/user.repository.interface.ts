import type { IUser } from "../entities/user.entity.js";

import type {
    IBaseRepository,
} from "../../../../shared/interfaces/base.repository.interface.js";

export type CreateUserData = Omit<
    IUser,
    "id" | "createdAt" | "updatedAt"
>;

export interface IUserRepository
    extends IBaseRepository<IUser, CreateUserData> {

    findByEmail(email: string): Promise<IUser | null>;

    updatePasswordHash(
        userId: string,
        currentPasswordHash: string,
        newPasswordHash: string
    ): Promise<boolean>;

    updateLastLogin(
        userId: string,
        lastLoginAt: Date
    ): Promise<void>;
}