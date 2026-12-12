import type { ITransactionContext } from "./transaction-context.interface.js";

export interface ITransactionManager {
  execute<T>(operation: (context: ITransactionContext) => Promise<T>): Promise<T>;
}
