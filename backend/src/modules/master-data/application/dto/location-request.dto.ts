import type { LocationType } from "../../../../shared/constants/enums/index.js";

export interface IGetLocationsByTypeDTO {
  type: LocationType;
}

export interface IGetLocationsByParentDTO {
  parentId: string;
  type: LocationType;
}