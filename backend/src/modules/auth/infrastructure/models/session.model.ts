import {
  Schema,
  model,
  type Model,
  type Types,
} from "mongoose";
import { isSecurityVersion } from "../../domain/services/security-version.js";

export interface ISessionModel {
  _id: string;
  userId: Types.ObjectId;

  refreshTokenHash: string;
  securityVersion: number;
  admissionAuthorizationFence?: number;

  expiresAt: Date;
  revokedAt: Date | null;

  createdAt: Date;
  updatedAt: Date;
}

const sessionSchema = new Schema<ISessionModel>(
  {
    admissionAuthorizationFence: { type: Number, default: undefined },
    _id: {
      type: String,
      required: true,
    },

    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    refreshTokenHash: {
      type: String,
      required: true,
    },

    securityVersion: {
      type: Number,
      required: true,
      validate: isSecurityVersion,
    },

    expiresAt: {
      type: Date,
      required: true,
    },

    revokedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: "sessions",
  }
);

sessionSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0 }
);

sessionSchema.index({
  userId: 1,
  revokedAt: 1,
});

export const SessionModel: Model<ISessionModel> =
  model<ISessionModel>("Session", sessionSchema);
