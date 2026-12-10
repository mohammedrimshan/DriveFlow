import type { LocationType } from "../../../../shared/constants/enums/index.js";

export interface ILocationResponseDTO {
  id: string;
  type: LocationType;
  code: string;
  name: string;
  parentId: string | null;
}