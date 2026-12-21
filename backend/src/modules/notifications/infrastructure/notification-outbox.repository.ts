import mongoose from "mongoose";
import type { ITransactionContext } from "../../../shared/interfaces/transaction-context.interface.js";
import { requireMongoTransactionSession } from "../../../infrastructure/database/mongodb/mongo-transaction-context.js";
import type { INotificationOutbox, NotificationEvent } from "../domain/notification-event.js";
export class NotificationOutboxRepository implements INotificationOutbox {
  async append(event: NotificationEvent, context: ITransactionContext) {
    await mongoose.connection.db!.collection<NotificationEvent>("notification_outbox").insertOne(event,
      { session: requireMongoTransactionSession(context, mongoose.connection) });
  }
}
