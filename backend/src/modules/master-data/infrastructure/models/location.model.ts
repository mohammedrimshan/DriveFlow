import {
  Schema,
  model,
  Types,
  type Model,
} from "mongoose";

import { LocationType } from "../../../../shared/constants/enums/index.js";

export interface ILocationModel {
  type: LocationType;
  code: string;
  name: string;
  parentId: Types.ObjectId | null;
  source: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const locationSchema = new Schema<ILocationModel>(
  {
    type: {
      type: String,
      enum: Object.values(LocationType),
      required: true,
      immutable: true,
    },

    code: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
      immutable: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },

    parentId: {
      type: Schema.Types.ObjectId,
      ref: "Location",
      default: null,
    },

    source: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 50,
      immutable: true,
    },

    isActive: {
      type: Boolean,
      default: true,
      required: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: "locations",
  },
);

locationSchema.index(
  {
    source: 1,
    type: 1,
    code: 1,
  },
  {
    unique: true,
  },
);

locationSchema.index({
  parentId: 1,
  type: 1,
  isActive: 1,
  name: 1,
});

locationSchema.index({
  type: 1,
  isActive: 1,
  name: 1,
});

export const LocationModel: Model<ILocationModel> =
  model<ILocationModel>(
    "Location",
    locationSchema,
  );