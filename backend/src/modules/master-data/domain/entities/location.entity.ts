import type { LocationType } from "../../../../shared/constants/enums/index.js";

export interface ILocation {
  id: string;
  type: LocationType;
  code: string;
  name: string;
  parentId: string | null;
  source: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}