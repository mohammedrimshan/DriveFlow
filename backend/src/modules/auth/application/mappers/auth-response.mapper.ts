import type {
  IUser,
} from "../../domain/entities/user.entity.js";

import type {
  IAuthUserDTO,
} from "../dto/auth-response.dto.js";

export class AuthResponseMapper {
  static toDTO(user: IUser): IAuthUserDTO {
    return {
      id: user.id,

      email: user.email,
      phone: user.phone,

      role: user.role,
      accountStatus: user.accountStatus,
      verificationStatus: user.verificationStatus,

      isEmailVerified: user.isEmailVerified,
      isPhoneVerified: user.isPhoneVerified,

      lastLoginAt: user.lastLoginAt,

      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }
}