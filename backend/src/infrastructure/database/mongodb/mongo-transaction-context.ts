import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { mongo, type ClientSession, type Connection } from "mongoose";

import { ErrorMessage } from "../../../shared/constants/enums/index.js";
import type { ITransactionContext } from "../../../shared/interfaces/transaction-context.interface.js";

const transactionScope = new AsyncLocalStorage<MongoTransactionContext>();

export class MongoTransactionContext implements ITransactionContext {
  readonly transactionId = randomUUID();
  #active = false;

  constructor(
    private readonly session: ClientSession,
    private readonly connection: Connection,
  ) {}

  static hasCurrent(): boolean {
    return transactionScope.getStore() !== undefined;
  }

  async run<T>(operation: (context: ITransactionContext) => Promise<T>): Promise<T> {
    if (MongoTransactionContext.hasCurrent() || !this.session.inTransaction()) {
      throw new Error(ErrorMessage.INVALID_REQUEST);
    }

    this.#active = true;
    try {
      return await transactionScope.run(this, () => operation(this));
    } finally {
      this.#active = false;
    }
  }

  getSession(connection: Connection): ClientSession {
    if (!this.#active || transactionScope.getStore() !== this ||
      connection !== this.connection || this.session.hasEnded || !this.session.inTransaction()) {
      throw new Error(ErrorMessage.INVALID_REQUEST);
    }

    return this.session;
  }
}

export function getMongoSession(
  context: ITransactionContext | undefined,
  connection: Connection,
): ClientSession | null {
  if (context === undefined && !MongoTransactionContext.hasCurrent()) {
    return null;
  }

  if (!(context instanceof MongoTransactionContext)) {
    throw new Error(ErrorMessage.INVALID_REQUEST);
  }

  return context.getSession(connection);
}

export function requireMongoTransactionSession(context: ITransactionContext, connection: Connection): ClientSession {
  try {
    if (!(context instanceof MongoTransactionContext)) throw new Error(ErrorMessage.INVALID_REQUEST);
    // Call the original method to enforce the private active scope even on a forged override.
    const session = MongoTransactionContext.prototype.getSession.call(context, connection);
    // The installed driver checks the same internal client identity. Fail closed if its representation changes.
    const client = connection.getClient();
    if (!(session instanceof mongo.ClientSession) || session.hasEnded || !session.inTransaction() ||
      !(client instanceof mongo.MongoClient) || !("client" in session) || session.client !== client) {
      throw new Error(ErrorMessage.INVALID_REQUEST);
    }
    return session;
  } catch {
    throw new Error(ErrorMessage.INVALID_REQUEST);
  }
}
