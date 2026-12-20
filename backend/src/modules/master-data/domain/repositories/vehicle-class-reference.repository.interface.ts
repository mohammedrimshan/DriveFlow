import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { IMasterData } from "../entities/master-data.entity.js";

export type IVehicleClassReference = Readonly<Pick<IMasterData,
  "id" | "code" | "name" | "type" | "isActive">>;

export interface IVehicleClassReferenceRepository {
  /** Informational active set. Eligibility must be revalidated during submission. */
  listActiveVehicleClasses(): Promise<readonly IVehicleClassReference[]>;

  /** Callers must propagate failures out of the transaction callback to roll back all writes. */
  fenceActiveVehicleClasses(
    ids: readonly string[],
    context: ITransactionContext,
  ): Promise<readonly IVehicleClassReference[]>;
}
