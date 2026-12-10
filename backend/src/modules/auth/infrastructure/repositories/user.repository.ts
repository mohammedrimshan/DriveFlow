import type { HydratedDocument } from "mongoose";

import { BaseRepository } from "../../../../infrastructure/database/repositories/base.repository.js";

import type { IUser } from "../../domain/entities/user.entity.js";

import type {
    IUserRepository,
    CreateUserData,
} from "../../domain/repositories/user.repository.interface.js";

import {
    UserModel,
    type IUserModel,
} from "../models/user.model.js";

import { UserMapper } from "../mappers/user.mapper.js";

export class UserRepository
    extends BaseRepository<IUserModel, IUser, CreateUserData>
    implements IUserRepository {
    constructor() {
        super(UserModel);
    }

    protected toEntity(
        document: HydratedDocument<IUserModel>
    ): IUser {
        return UserMapper.toEntity(document);
    }

    protected toPersistence(
        data: CreateUserData
    ): Partial<IUserModel> {
        return {
            ...data,
            email: data.email.trim().toLowerCase(),
        };
    }

    override async findById(
        id: string
    ): Promise<IUser | null> {
        const document = await this.model
            .findById(id)
            .select("+passwordHash")
            .exec();

        return document
            ? this.toEntity(document)
            : null;
    }

    async findByEmail(
        email: string
    ): Promise<IUser | null> {
        const document = await this.model
            .findOne({
                email: email.trim().toLowerCase(),
            })
            .select("+passwordHash")
            .exec();

        return document
            ? this.toEntity(document)
            : null;
    }

    async updatePasswordHash(
        userId: string,
        currentPasswordHash: string,
        newPasswordHash: string
    ): Promise<boolean> {
        const result = await this.model.updateOne(
            {
                _id: userId,
                passwordHash: currentPasswordHash,
            },
            {
                $set: {
                    passwordHash: newPasswordHash,
                },
            },
            {
                runValidators: true,
            }
        );

        return result.matchedCount === 1;
    }

    async updateLastLogin(
        userId: string,
        lastLoginAt: Date
    ): Promise<void> {
        await this.model.updateOne(
            { _id: userId },
            {
                $set: {
                    lastLoginAt,
                },
            }
        );
    }
}