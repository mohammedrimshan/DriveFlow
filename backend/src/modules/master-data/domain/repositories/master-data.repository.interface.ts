import type { IMasterData } from "../entities/master-data.entity.js";
import type { MasterDataType } from "../../../../shared/constants/enums/index.js";
import type { IBaseRepository } from "../../../../shared/interfaces/base.repository.interface.js";

export type CreateMasterData = Omit<
  IMasterData,
  "id" | "createdAt" | "updatedAt"
>;

export type UpdateMasterData = Partial<
  Pick<IMasterData, "name" | "description" | "sortOrder">
>;

export interface IMasterDataFilter {
  type?: MasterDataType;
  isActive?: boolean;
  search?: string;
}

export interface IMasterDataRepository
  extends IBaseRepository<IMasterData, CreateMasterData> {

  findByCode(
    type: MasterDataType,
    code: string,
  ): Promise<IMasterData | null>;

  findAll(
    filter: IMasterDataFilter,
  ): Promise<IMasterData[]>;

  findActiveByType(
    type: MasterDataType,
  ): Promise<IMasterData[]>;

  update(
    id: string,
    data: UpdateMasterData,
  ): Promise<IMasterData | null>;

  updateStatus(
    id: string,
    isActive: boolean,
  ): Promise<IMasterData | null>;
}