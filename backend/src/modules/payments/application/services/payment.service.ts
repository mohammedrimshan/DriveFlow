import { createHash, randomUUID } from "node:crypto";
import { AccountStatus, PaymentMethod, UserRole, VerificationStatus, ErrorMessage } from "../../../../shared/constants/enums/index.js";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../../../../shared/errors/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { ITransactionManager } from "../../../../shared/interfaces/transaction-manager.interface.js";
import type { AdmissionActor, IAdmissionIdentityRepository } from "../../../auth/domain/repositories/admission-identity.repository.interface.js";
import type { IAdmissionRepository } from "../../../admissions/domain/repositories/admission.repository.interface.js";
import type { Admission } from "../../../admissions/domain/entities/admission.entity.js";
import type { IAdmissionProfileRepository } from "../../../students/domain/repositories/admission-profile.repository.interface.js";
import type { AdmissionService } from "../../../admissions/application/services/admission.service.js";
import type { IPaymentRepository } from "../../domain/repositories/payment.repository.interface.js";
import type { Payment, PaymentValues, Receipt } from "../../domain/entities/payment.entity.js";
import type { IPrivateReceiptStorage } from "../../domain/services/private-receipt-storage.interface.js";
import { validateReceiptFile } from "../../domain/services/receipt-file-policy.js";
import { financialSummary, recordAmount } from "../../domain/services/payment-eligibility.js";

export type PaymentInput = PaymentValues & { operationId: string };
export type CorrectionInput = PaymentInput & { expectedRevision: number; reason: string };
const STAGED_RECEIPT_MS = 24 * 60 * 60 * 1000;
function digest(parts: readonly unknown[]) { return createHash("sha256").update(JSON.stringify(parts)).digest("hex"); }
function values(input: PaymentInput): PaymentValues {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0 || (input.method !== PaymentMethod.CASH && input.method !== PaymentMethod.UPI) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(input.paymentDate) || !Number.isFinite(Date.parse(input.paymentDate)) ||
    new Date(input.paymentDate).toISOString().slice(0,10) !== input.paymentDate || input.paymentDate > new Date().toISOString().slice(0,10)) throw new ValidationError();
  return { amountMinor: input.amountMinor, method: input.method, paymentDate: input.paymentDate, receiptId: input.receiptId };
}
function dto(payment: Payment) {
  return { id: payment._id, admissionId: payment.admissionId, studentId: payment.studentId, currency: payment.currency,
    amountMinor: payment.effective.amountMinor, method: payment.effective.method, paymentDate: payment.effective.paymentDate,
    confirmedAt: payment.confirmedAt, receiptId: payment.effective.receiptId, revision: payment.revision };
}
export class PaymentService {
  constructor(private readonly repository: IPaymentRepository, private readonly admissions: IAdmissionRepository,
    private readonly admission: Pick<AdmissionService, "authorize" | "load" | "maybeActivate" | "emit">,
    private readonly identities: IAdmissionIdentityRepository, private readonly profiles: IAdmissionProfileRepository,
    private readonly transactions: ITransactionManager, private readonly storage: IPrivateReceiptStorage) {}

  private async attach(admission: Admission, receiptId: string, actor: AdmissionActor, operationId: string, purpose: Receipt["purpose"], paymentId: string, context: ITransactionContext) {
    const receipt = await this.repository.receipt(receiptId, context);
    if (!receipt || receipt.admissionId !== admission._id || receipt.studentId !== admission.studentId || receipt.userId !== admission.userId ||
      receipt.uploaderId !== actor.userId || receipt.operationId !== operationId || receipt.purpose !== purpose || receipt.attachedTo || receipt.expiresAt <= new Date()) throw new ValidationError(ErrorMessage.INVALID_DOCUMENT);
    await this.repository.attach(receipt, paymentId, new Date(), context);
  }

  async authorizeUpload(id: string, purpose: Receipt["purpose"], actor: AdmissionActor) {
    return this.transactions.execute(async (context) => {
      await this.admission.authorize(actor, context, purpose === "CORRECTION");
      const { admission, student } = await this.admission.load(id, context);
      if (student.accountStatus !== AccountStatus.ACTIVE || (purpose === "PAYMENT" && student.verificationStatus === VerificationStatus.REJECTED)) throw new ForbiddenError();
      if (purpose === "PAYMENT" && (student.verificationStatus === VerificationStatus.INCOMPLETE || admission.paidMinor === null || !admission.terms)) throw new ForbiddenError();
      if (purpose === "CORRECTION" && (admission.paidMinor === null || !admission.terms)) throw new ForbiddenError();
      await this.identities.fenceStudent(student, context);
      return admission;
    });
  }

  async upload(id: string, operationId: string, purpose: Receipt["purpose"], actor: AdmissionActor, bytes: Buffer) {
    const admission = await this.authorizeUpload(id, purpose, actor);
    const format = validateReceiptFile(bytes);
    const receiptId = randomUUID();
    const assetId = "receipt-" + receiptId;
    await this.storage.upload(assetId, format, bytes);
    // On ambiguous persistence failure leave the private object for controlled reconciliation.
    const now = new Date();
    const receipt: Receipt = { _id: receiptId, admissionId: id, studentId: admission.studentId, userId: admission.userId,
      uploaderId: actor.userId, operationId, purpose, assetId, format, bytes: bytes.length, createdAt: now,
      expiresAt: new Date(now.getTime() + STAGED_RECEIPT_MS), attachedTo: null };
    await this.transactions.execute(async (context) => {
      await this.admission.authorize(actor, context, purpose === "CORRECTION");
      const current = await this.admission.load(id, context);
      if (current.student.accountStatus !== AccountStatus.ACTIVE || (purpose === "PAYMENT" && current.student.verificationStatus === VerificationStatus.REJECTED)) throw new ForbiddenError();
      if (current.admission.paidMinor === null || !current.admission.terms || (purpose === "PAYMENT" && current.student.verificationStatus === VerificationStatus.INCOMPLETE)) throw new ForbiddenError();
      await this.identities.fenceStudent(current.student, context);
      await this.repository.createReceipt(receipt, context);
    });
    return { id: receiptId, expiresAt: receipt.expiresAt };
  }

  async confirm(id: string, input: PaymentInput, actor: AdmissionActor) {
    const data = values(input);
    const requestDigest = digest(["confirm", id, actor.userId, data]);
    const paymentId = randomUUID();
    return this.transactions.execute(async (context) => {
      await this.admission.authorize(actor, context);
      const { admission, student } = await this.admission.load(id, context);
      const existing = await this.repository.findOperation(id, input.operationId, context);
      if (existing) {
        if (existing.requestDigest !== requestDigest) throw new ConflictError();
        return dto(existing);
      }
      if (await this.repository.findCorrection(id, input.operationId, context)) throw new ConflictError();
      if (student.accountStatus !== AccountStatus.ACTIVE || student.verificationStatus === VerificationStatus.REJECTED ||
        student.verificationStatus === VerificationStatus.INCOMPLETE || !admission.terms || admission.paidMinor === null) throw new ForbiddenError();
      await this.identities.fenceStudent(student, context);
      const paid = recordAmount(admission.totalMinor, admission.paidMinor, data.amountMinor);
      const now = new Date();
      await this.attach(admission, data.receiptId, actor, input.operationId, "PAYMENT", paymentId, context);
      const payment: Payment = { _id: paymentId, admissionId: id, studentId: admission.studentId, userId: admission.userId, currency: "INR",
        original: data, effective: data, revision: 1, operationId: input.operationId, requestDigest, confirmedBy: actor.userId, confirmedAt: now };
      await this.repository.create(payment, context);
      const next = { ...admission, revision: admission.revision + 1, paidMinor: paid };
      const final = await this.admission.maybeActivate(next, student, actor.userId, now, context);
      await this.admissions.replace(admission, final, context);
      const status = financialSummary(final.totalMinor, final.terms, paid).status;
      await this.profiles.updatePaymentProjection(final.studentId, status, actor.userId, now, context);
      await this.admission.emit("PAYMENT_CONFIRMED", final, now, context);
      if (student.verificationStatus === VerificationStatus.APPROVED && admission.paidMinor < admission.terms.minimumAdvanceMinor && paid >= admission.terms.minimumAdvanceMinor)
        await this.admission.emit("CLASS_PAYMENT_RESTORED", final, now, context);
      return dto(payment);
    });
  }

  async correct(paymentId: string, input: CorrectionInput, actor: AdmissionActor) {
    const corrected = values(input);
    const reason = input.reason.trim();
    if (!reason || reason.length > 1000) throw new ValidationError();
    const requestDigest = digest(["correct", paymentId, actor.userId, input.expectedRevision, corrected, reason]);
    return this.transactions.execute(async (context) => {
      await this.admission.authorize(actor, context, true);
      const payment = await this.repository.find(paymentId, context);
      if (!payment) throw new NotFoundError();
      const { admission, student } = await this.admission.load(payment.admissionId, context);
      const existing = await this.repository.findCorrection(admission._id, input.operationId, context);
      if (existing) {
        if (existing.requestDigest !== requestDigest) throw new ConflictError();
        return { correctionId: existing._id, paymentId, revision: existing.revision };
      }
      if (await this.repository.findOperation(admission._id, input.operationId, context) || payment.revision !== input.expectedRevision ||
        admission.paidMinor === null || !admission.terms) throw new ConflictError();
      const previous = payment.effective;
      const evidenceChanged = previous.receiptId !== corrected.receiptId;
      if ((previous.amountMinor !== corrected.amountMinor || previous.method !== corrected.method) && !evidenceChanged) throw new ValidationError(ErrorMessage.INVALID_DOCUMENT);
      if (JSON.stringify(previous) === JSON.stringify(corrected)) throw new ValidationError();
      await this.identities.fenceStudent(student, context);
      const paid = recordAmount(admission.totalMinor, admission.paidMinor, corrected.amountMinor, previous.amountMinor);
      const now = new Date();
      if (evidenceChanged) await this.attach(admission, corrected.receiptId, actor, input.operationId, "CORRECTION", paymentId, context);
      const correction = { _id: randomUUID(), paymentId, admissionId: admission._id, operationId: input.operationId, requestDigest,
        revision: payment.revision + 1, previous, corrected, reason, actorId: actor.userId, occurredAt: now };
      await this.repository.correct(payment, correction, context);
      const next = { ...admission, paidMinor: paid, revision: admission.revision + 1 };
      // Corrections never revoke approved admission. A correction cannot activate rejected or blocked accounts.
      const final = student.verificationStatus === VerificationStatus.UNDER_REVIEW && student.accountStatus === AccountStatus.ACTIVE
        ? await this.admission.maybeActivate(next, student, actor.userId, now, context) : next;
      await this.admissions.replace(admission, final, context);
      await this.profiles.updatePaymentProjection(final.studentId, financialSummary(final.totalMinor, final.terms, paid).status, null, now, context);
      await this.admission.emit("PAYMENT_CORRECTED", final, now, context);
      if (student.verificationStatus === VerificationStatus.APPROVED && admission.paidMinor >= admission.terms.minimumAdvanceMinor && paid < admission.terms.minimumAdvanceMinor)
        await this.admission.emit("CLASS_PAYMENT_RESTRICTED", final, now, context);
      if (student.verificationStatus === VerificationStatus.APPROVED && admission.paidMinor < admission.terms.minimumAdvanceMinor && paid >= admission.terms.minimumAdvanceMinor)
        await this.admission.emit("CLASS_PAYMENT_RESTORED", final, now, context);
      return { correctionId: correction._id, paymentId, revision: correction.revision };
    });
  }

  async list(admissionId: string, page: number, limit: number) { await this.admission.load(admissionId); return (await this.repository.list(admissionId, page, limit)).map(dto); }
  async own(userId: string, page: number, limit: number) {
    const record = await this.admissions.findByUser(userId);
    return record ? this.list(record._id, page, limit) : [];
  }
  async correctionHistory(paymentId: string, page: number, limit: number) {
    if (!await this.repository.find(paymentId)) throw new NotFoundError();
    return (await this.repository.corrections(paymentId, page, limit)).map(({ _id, previous, corrected, actorId, occurredAt, reason, revision }) => ({ id: _id, previous, corrected, actorId, occurredAt, reason, revision }));
  }
  async retrievePayment(paymentId: string, userId: string) {
    const payment = await this.repository.find(paymentId);
    if (!payment) throw new NotFoundError();
    return this.retrieve(payment.effective.receiptId, userId);
  }
  async retrieve(receiptId: string, userId: string) {
    const actor = await this.identities.find(userId);
    const receipt = await this.repository.receipt(receiptId);
    if (!actor || actor.accountStatus !== AccountStatus.ACTIVE || !receipt?.attachedTo) throw new NotFoundError();
    if (actor.role === UserRole.STUDENT ? receipt.userId !== userId : (actor.role !== UserRole.STAFF && actor.role !== UserRole.SUPER_ADMIN) || actor.verificationStatus !== VerificationStatus.APPROVED) throw new NotFoundError();
    return this.storage.retrievalUrl(receipt.assetId, receipt.format);
  }
}
