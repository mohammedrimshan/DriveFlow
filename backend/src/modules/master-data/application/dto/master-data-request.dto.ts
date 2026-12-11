import type { MasterDataType } from "../../../../shared/constants/enums/index.js";

export interface IGetMasterDataByTypeDTO {
  type: MasterDataType;
}

export interface IGetMasterDataListDTO {
  type?: MasterDataType;
  isActive?: boolean;
  search?: string;
}

export interface ICreateMasterDataDTO {
  type: MasterDataType;
  code: string;
  name: string;
  description?: string | null;
  sortOrder?: number;
  isActive?: boolean;
}

export interface IUpdateMasterDataDTO {
  id: string;
  name?: string;
  description?: string | null;
  sortOrder?: number;
}

export interface IUpdateMasterDataStatusDTO {
  id: string;
  isActive: boolean;
}