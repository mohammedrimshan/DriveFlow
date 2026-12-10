import {
  Schema,
  model,
  type Model,
} from "mongoose";

import {
  UserRole,
  AccountStatus,
  VerificationStatus,
} from "../../../../shared/constants/enums/index.js";

export interface IUserModel {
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

const userSchema = new Schema<IUserModel>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    phone: {
      type: String,
      default: null,
      trim: true,
    },

    passwordHash: {
      type: String,
      required: true,
      select: false,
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
    },

    isPhoneVerified: {
      type: Boolean,
      default: false,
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

export const UserModel: Model<IUserModel> =
  model<IUserModel>("User", userSchema);