import type { HydratedDocument } from "mongoose";

import type { IUser } from "../../domain/entities/user.entity.js";
import type { IUserModel } from "../models/user.model.js";

export class UserMapper {
  static toEntity(
    document: HydratedDocument<IUserModel>
  ): IUser {
    return {
      id: document._id.toString(),

      email: document.email ?? null,
      phone: document.phone,
      passwordHash: document.passwordHash,
      securityVersion: document.securityVersion,

      role: document.role,
      accountStatus: document.accountStatus,
      verificationStatus: document.verificationStatus,

      isEmailVerified: document.isEmailVerified,
      isPhoneVerified: document.isPhoneVerified,

      lastLoginAt: document.lastLoginAt,

      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
    };
  }
}
