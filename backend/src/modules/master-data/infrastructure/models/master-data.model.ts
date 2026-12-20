import { Schema, model, type Model } from "mongoose";

import { MasterDataType } from "../../../../shared/constants/enums/index.js";

export interface IMasterDataModel {
  type: MasterDataType;
  code: string;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  referenceFence?: number;
  createdAt: Date;
  updatedAt: Date;
}

const masterDataSchema = new Schema<IMasterDataModel>(
  {
    type: {
      type: String,
      enum: Object.values(MasterDataType),
      required: true,
      immutable: true,
    },

    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      immutable: true,
      maxlength: 50,
      match: /^[A-Z0-9_-]+$/,
    },

    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },

    sortOrder: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: "Sort order must be an integer",
      },
    },

    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },

    referenceFence: {
      type: Number,
      default: undefined,
      select: false,
      validate: (value: number) => Number.isSafeInteger(value) && value >= 0,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: "master_data",
  },
);

masterDataSchema.index(
  {
    type: 1,
    code: 1,
  },
  {
    unique: true,
  },
);

masterDataSchema.index({
  type: 1,
  isActive: 1,
  sortOrder: 1,
  name: 1,
});

export const MasterDataModel: Model<IMasterDataModel> =
  model<IMasterDataModel>(
    "MasterData",
    masterDataSchema,
  );
