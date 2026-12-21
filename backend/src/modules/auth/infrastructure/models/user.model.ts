import {
  Schema,
  Query,
  model,
  type Model,
} from "mongoose";
import { z } from "zod";

import {
  UserRole,
  AccountStatus,
  VerificationStatus,
} from "../../../../shared/constants/enums/index.js";
import { normalizeIndianMobile } from "../../../../shared/validators/indian-mobile.validator.js";
import { isSecurityVersion } from "../../domain/services/security-version.js";

const emailSchema = z.email();

export interface IUserModel {
  email: string | null;
  phone: string | null;
  passwordHash: string;
  securityVersion: number;
  admissionAuthorizationFence?: number;

  role: UserRole;
  accountStatus: AccountStatus;
  verificationStatus: VerificationStatus;

  isEmailVerified: boolean;
  isPhoneVerified: boolean;

  lastLoginAt: Date | null;

  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUserModel>(
  {
    admissionAuthorizationFence: { type: Number, default: undefined },
    email: {
      type: String,
      default: null,
      required(this: unknown): boolean {
        return typeof this !== "object" || this === null ||
          !("role" in this) || this.role !== UserRole.STUDENT ||
          !("isPhoneVerified" in this) || this.isPhoneVerified !== true ||
          !("phone" in this) || typeof this.phone !== "string" ||
          normalizeIndianMobile(this.phone) !== this.phone;
      },
      lowercase: true,
      trim: true,
      validate: (value: string | null) => value === null || emailSchema.safeParse(value).success,
    },

    phone: {
      type: String,
      default: null,
      trim: true,
      validate: (value: string | null) => value === null || normalizeIndianMobile(value) === value,
    },

    passwordHash: {
      type: String,
      required: true,
      select: false,
    },

    securityVersion: {
      type: Number,
      required: true,
      validate: isSecurityVersion,
    },

    role: {
      type: String,
      enum: Object.values(UserRole),
      required: true,
    },

    accountStatus: {
      type: String,
      enum: Object.values(AccountStatus),
      default: AccountStatus.ACTIVE,
      required: true,
    },

    verificationStatus: {
      type: String,
      enum: Object.values(VerificationStatus),
      default: VerificationStatus.INCOMPLETE,
      required: true,
    },

    isEmailVerified: {
      type: Boolean,
      default: false,
      validate: {
        validator(this: unknown, value: boolean): boolean {
          return !value || (typeof this === "object" && this !== null &&
            "email" in this && emailSchema.safeParse(this.email).success);
        },
      },
    },

    isPhoneVerified: {
      type: Boolean,
      default: false,
      validate: {
        validator(this: unknown, value: boolean): boolean {
          if (!value) return true;

          const phone: unknown = this instanceof Query
            ? this.get("phone")
            : typeof this === "object" && this !== null && "phone" in this ? this.phone : undefined;
          return typeof phone === "string" && normalizeIndianMobile(phone) === phone;
        },
      },
    },

    lastLoginAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: "users",
  }
);

userSchema.index({
  role: 1,
  verificationStatus: 1,
});

userSchema.index({ phone: 1 });

userSchema.index({ email: 1 }, {
  name: "uq_users_email",
  unique: true,
  partialFilterExpression: { email: { $type: "string" } },
});

userSchema.index({ phone: 1 }, {
  name: "uq_users_verified_student_phone",
  unique: true,
  partialFilterExpression: {
    role: UserRole.STUDENT,
    isPhoneVerified: true,
    phone: { $type: "string" },
  },
});

export const UserModel: Model<IUserModel> =
  model<IUserModel>("User", userSchema);
