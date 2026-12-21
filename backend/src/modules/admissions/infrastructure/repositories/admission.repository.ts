import { isDeepStrictEqual } from "node:util";
import mongoose from "mongoose";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import { getMongoSession, requireMongoTransactionSession } from "../../../../infrastructure/database/mongodb/mongo-transaction-context.js";
import { ConflictError } from "../../../../shared/errors/index.js";
import type { Admission } from "../../domain/entities/admission.entity.js";
import type { IAdmissionRepository } from "../../domain/repositories/admission.repository.interface.js";

export class AdmissionRepository implements IAdmissionRepository {
  private collection() { return mongoose.connection.db!.collection<Admission>("admissions"); }
  async create(admission: Admission, context: ITransactionContext) {
    await this.collection().insertOne(admission, { session: requireMongoTransactionSession(context, mongoose.connection) });
  }
  find(id: string, context?: ITransactionContext) {
    const session = getMongoSession(context, mongoose.connection);
    return this.collection().findOne({ _id: id }, { ...(session ? { session } : {}) });
  }
  findByUser(userId: string, context?: ITransactionContext) {
    const session = getMongoSession(context, mongoose.connection);
    return this.collection().findOne({ userId }, { ...(session ? { session } : {}) });
  }
  list(page: number, limit: number) {
    return this.collection().find().sort({ createdAt: -1, _id: 1 }).skip((page - 1) * limit).limit(limit).toArray();
  }
  async replace(current: Admission, next: Admission, context: ITransactionContext) {
    if (current._id !== next._id || current.userId !== next.userId || current.studentId !== next.studentId ||
      (current.paidMinor === null && next.paidMinor !== null) || current.totalMinor !== next.totalMinor || !isDeepStrictEqual(current.terms, next.terms) || !isDeepStrictEqual(current.history, next.history.slice(0,current.history.length)) ||
      next.revision !== current.revision + 1 || !Number.isSafeInteger(next.revision)) throw new ConflictError();
    const result = await this.collection().replaceOne({ _id: current._id, revision: current.revision }, next,
      { session: requireMongoTransactionSession(context, mongoose.connection) });
    if (result.matchedCount !== 1) throw new ConflictError();
  }
}
