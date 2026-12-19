import mongoose, { type Connection } from "mongoose";

import { ErrorMessage } from "../../../shared/constants/enums/index.js";
import type { ITransactionContext } from "../../../shared/interfaces/transaction-context.interface.js";
import type { ITransactionManager } from "../../../shared/interfaces/transaction-manager.interface.js";
import { MongoTransactionContext } from "./mongo-transaction-context.js";

export class MongoTransactionManager implements ITransactionManager {
  constructor(private readonly connection: Connection = mongoose.connection) {}

  async execute<T>(operation: (context: ITransactionContext) => Promise<T>): Promise<T> {
    if (MongoTransactionContext.hasCurrent()) {
      throw new Error(ErrorMessage.INVALID_REQUEST);
    }

    const session = await this.connection.startSession();
    let failed = false;
    try {
      // The driver may replay the callback. Keep all operations sequential and database-only.
      return await session.withTransaction(() =>
        new MongoTransactionContext(session, this.connection).run(operation),
      );
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      try {
        await session.endSession();
      } catch (error) {
        // A cleanup failure must not mask the original operation or commit error.
        if (!failed) {
          throw error;
        }
      }
    }
  }
}
