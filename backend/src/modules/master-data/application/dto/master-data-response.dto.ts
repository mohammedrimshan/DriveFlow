import type { MasterDataType } from "../../../../shared/constants/enums/index.js";

export interface IMasterDataOptionDTO {
  id: string;
  code: string;
  name: string;
}

export interface IMasterDataResponseDTO {
  id: string;
  type: MasterDataType;
  code: string;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}