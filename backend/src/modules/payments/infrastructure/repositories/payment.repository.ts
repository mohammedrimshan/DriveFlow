import mongoose from "mongoose";
import { getMongoSession, requireMongoTransactionSession } from "../../../../infrastructure/database/mongodb/mongo-transaction-context.js";
import { ConflictError } from "../../../../shared/errors/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { Payment, PaymentCorrection, Receipt } from "../../domain/entities/payment.entity.js";
import type { IPaymentRepository } from "../../domain/repositories/payment.repository.interface.js";

export class PaymentRepository implements IPaymentRepository {
  private payments() { return mongoose.connection.db!.collection<Payment>("payments"); }
  private receipts() { return mongoose.connection.db!.collection<Receipt>("payment_receipt_assets"); }
  private history() { return mongoose.connection.db!.collection<PaymentCorrection>("payment_corrections"); }
  private session(context: ITransactionContext) { return requireMongoTransactionSession(context, mongoose.connection); }
  private optional(context?: ITransactionContext) {
    const session = getMongoSession(context, mongoose.connection);
    return session ? { session } : {};
  }
  find(id: string, context?: ITransactionContext) { return this.payments().findOne({ _id: id }, this.optional(context)); }
  findOperation(admissionId: string, operationId: string, context: ITransactionContext) { return this.payments().findOne({ admissionId, operationId }, { session: this.session(context) }); }
  findCorrection(admissionId: string, operationId: string, context: ITransactionContext) { return this.history().findOne({ admissionId, operationId }, { session: this.session(context) }); }
  list(admissionId: string, page: number, limit: number) { return this.payments().find({ admissionId }).sort({ confirmedAt: -1, _id: 1 }).skip((page - 1) * limit).limit(limit).toArray(); }
  corrections(paymentId: string, page: number, limit: number) { return this.history().find({ paymentId }).sort({ revision: 1 }).skip((page - 1) * limit).limit(limit).toArray(); }
  async create(payment: Payment, context: ITransactionContext) { await this.payments().insertOne(payment, { session: this.session(context) }); }
  async correct(current: Payment, correction: PaymentCorrection, context: ITransactionContext) {
    const session = this.session(context);
    const result = await this.payments().updateOne({ _id: current._id, admissionId: current.admissionId, revision: current.revision },
      { $set: { effective: correction.corrected }, $inc: { revision: 1 } }, { session });
    if (result.matchedCount !== 1) throw new ConflictError();
    await this.history().insertOne(correction, { session });
  }
  async expiredStaged(now: Date, limit: number) {
    return this.receipts().find({ attachedTo: null, expiresAt: { $lte: now } }).sort({ expiresAt: 1 }).limit(limit).toArray();
  }
  async createReceipt(receipt: Receipt, context: ITransactionContext) { await this.receipts().insertOne(receipt, { session: this.session(context) }); }
  receipt(id: string, context?: ITransactionContext) { return this.receipts().findOne({ _id: id }, this.optional(context)); }
  async attach(receipt: Receipt, paymentId: string, now: Date, context: ITransactionContext) {
    const result = await this.receipts().updateOne({ _id: receipt._id, admissionId: receipt.admissionId, userId: receipt.userId,
      studentId: receipt.studentId, uploaderId: receipt.uploaderId, operationId: receipt.operationId, purpose: receipt.purpose, attachedTo: null, expiresAt: { $gt: now } },
      { $set: { attachedTo: paymentId } }, { session: this.session(context) });
    if (result.matchedCount !== 1) throw new ConflictError();
  }
}
