import type { ILocation } from "../entities/location.entity.js";
import type { LocationType } from "../../../../shared/constants/enums/index.js";
import type { IBaseRepository } from "../../../../shared/interfaces/base.repository.interface.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";

export type CreateLocation = Omit<
  ILocation,
  "id" | "createdAt" | "updatedAt"
>;

export interface ILocationRepository
  extends IBaseRepository<ILocation, CreateLocation> {

  findByCode(
    type: LocationType,
    code: string,
    source: string,
  ): Promise<ILocation | null>;

  findActiveByType(
    type: LocationType,
  ): Promise<ILocation[]>;

  findActiveByParent(
    parentId: string,
    type: LocationType,
  ): Promise<ILocation[]>;

  findByIds(
    ids: string[],
    context?: ITransactionContext,
  ): Promise<ILocation[]>;
}
