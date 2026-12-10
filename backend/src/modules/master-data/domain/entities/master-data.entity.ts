import type { MasterDataType } from "../../../../shared/constants/enums/index.js";

export interface IMasterData {
  id: string;
  type: MasterDataType;
  code: string;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}