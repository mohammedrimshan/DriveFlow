import type { NotificationEvent } from "../../../modules/notifications/domain/notification-event.js";
import type { Admission } from "../../../modules/admissions/domain/entities/admission.entity.js";
import type { Payment, PaymentCorrection, Receipt } from "../../../modules/payments/domain/entities/payment.entity.js";
import { validateFinancialTerms } from "../../../modules/courses/domain/services/course-financial-terms.js";
import { isDeepStrictEqual } from "node:util";
import { Types, type mongo } from "mongoose";
import { financialSummary } from "../../../modules/payments/domain/services/payment-eligibility.js";
import { UserRole, VerificationStatus } from "../../../shared/constants/enums/index.js";
import { assertCoursePersistenceReady } from "./courses-migration-indexes.js";
import { assertMobileRegistrationReady } from "./students-v2-migration.js";

export const ADMISSION_COLLECTIONS = ["admissions", "payments", "payment_corrections", "payment_receipt_assets", "notification_outbox"] as const;
export type AdmissionCollection = typeof ADMISSION_COLLECTIONS[number];
export interface AdmissionIndex { collection: AdmissionCollection; name: string; key: Record<string, 1 | -1>; unique?: true }
export const ADMISSION_INDEXES: readonly AdmissionIndex[] = [
  { collection: "admissions", name: "uq_admissions_student", key: { studentId: 1 }, unique: true },
  { collection: "admissions", name: "uq_admissions_user", key: { userId: 1 }, unique: true },
  { collection: "admissions", name: "idx_admissions_created", key: { createdAt: -1, _id: 1 } },
  { collection: "payments", name: "uq_payment_operation", key: { admissionId: 1, operationId: 1 }, unique: true },
  { collection: "payments", name: "idx_payment_history", key: { admissionId: 1, confirmedAt: -1, _id: 1 } },
  { collection: "payment_corrections", name: "uq_correction_operation", key: { admissionId: 1, operationId: 1 }, unique: true },
  { collection: "payment_corrections", name: "uq_correction_revision", key: { paymentId: 1, revision: 1 }, unique: true },
  { collection: "payment_receipt_assets", name: "uq_receipt_asset", key: { assetId: 1 }, unique: true },
  { collection: "payment_receipt_assets", name: "idx_receipt_reconciliation", key: { attachedTo: 1, expiresAt: 1 } },
  { collection: "notification_outbox", name: "idx_notification_outbox_time", key: { occurredAt: 1, _id: 1 } },
];

const string = { bsonType: "string" };
const date = { bsonType: "date" };
const integer = { bsonType: ["int", "long", "double"], minimum: 0, maximum: Number.MAX_SAFE_INTEGER, multipleOf: 1 };
const positive = { ...integer, minimum: 1 };
const nullableString = { bsonType: ["string", "null"] };
const nullableDate = { bsonType: ["date", "null"] };
const paymentValues = { bsonType: "object", required: ["amountMinor", "method", "paymentDate", "receiptId"],
  properties: { amountMinor: positive, method: { enum: ["CASH", "UPI"] }, paymentDate: string, receiptId: string } };
function rules(properties: mongo.Document) {
  return { $jsonSchema: { bsonType: "object", required: Object.keys(properties), properties } };
}
export const ADMISSION_VALIDATORS: Record<AdmissionCollection, mongo.Document> = {
  admissions: rules({ _id: string, studentId: string, userId: string, totalMinor: positive, terms: { bsonType: ["object", "null"] },
    termsConfiguredBy: nullableString, termsConfiguredAt: nullableDate, termsReason: nullableString, paidMinor: { ...integer, bsonType: ["int", "long", "double", "null"] },
    revision: positive, reviewedBy: nullableString, reviewedAt: nullableDate, approvedBy: nullableString, approvedAt: nullableDate,
    rejectionReason: nullableString, history: { bsonType: "array" }, createdAt: date }),
  payments: rules({ _id: string, admissionId: string, studentId: string, userId: string, currency: { enum: ["INR"] },
    original: paymentValues, effective: paymentValues, revision: positive, operationId: string, requestDigest: string, confirmedBy: string, confirmedAt: date }),
  payment_corrections: rules({ _id: string, paymentId: string, admissionId: string, operationId: string, requestDigest: string,
    revision: positive, previous: paymentValues, corrected: paymentValues, reason: string, actorId: string, occurredAt: date }),
  payment_receipt_assets: rules({ _id: string, admissionId: string, studentId: string, userId: string, uploaderId: string, operationId: string,
    purpose: { enum: ["PAYMENT", "CORRECTION"] }, assetId: string, format: { enum: ["jpg", "png", "pdf"] }, bytes: { ...positive, maximum: 5242880 },
    createdAt: date, expiresAt: date, attachedTo: nullableString }),
  notification_outbox: rules({ _id: string, type: string, admissionId: string, userId: string, occurredAt: date, revision: positive, audience: { enum: ["STUDENT_AND_AUTHORIZED_STAFF"] } }),
};

export function planAdmissionIndexes(indexes: ReadonlyMap<string, readonly mongo.IndexDescriptionInfo[]>) {
  const missing: AdmissionIndex[] = [];
  const incompatible: string[] = [];
  for (const expected of ADMISSION_INDEXES) {
    const current = indexes.get(expected.collection) ?? [];
    const equalKey = (entry: mongo.IndexDescriptionInfo) => isDeepStrictEqual(Object.entries(entry.key), Object.entries(expected.key));
    const matches = current.filter((entry) => entry.name === expected.name || equalKey(entry));
    if (!matches.length) missing.push(expected);
    else if (matches.length !== 1 || !matches.every((entry) => entry.name === expected.name && equalKey(entry) &&
      Boolean(entry.unique) === Boolean(expected.unique) && !entry.sparse && !entry.hidden && !entry.collation &&
      entry.partialFilterExpression === undefined && entry.expireAfterSeconds === undefined)) incompatible.push(expected.name);
  }
  return { missing, incompatible };
}

export async function inspectAdmissionPersistence(db: mongo.Db) {
  await assertCoursePersistenceReady(true, db);
  await assertMobileRegistrationReady(true, db);
  const catalog = await db.listCollections({}, { nameOnly: false }).toArray();
  const collections = new Set(catalog.map((item) => item.name));
  const missingCollections = ADMISSION_COLLECTIONS.filter((name) => !collections.has(name));
  const blockers: string[] = [];
  const indexes = new Map<string, mongo.IndexDescriptionInfo[]>();
  for (const name of ADMISSION_COLLECTIONS) {
    if (!collections.has(name)) continue;
    const entry = catalog.find((item) => item.name === name);
    if (!entry || entry.type !== "collection" || !entry.options || entry.options.capped || entry.options.timeseries || entry.options.collation || entry.options.clusteredIndex ||
      !isDeepStrictEqual(entry.options.validator, ADMISSION_VALIDATORS[name]) || (entry.options.validationAction && entry.options.validationAction !== "error") ||
      (entry.options.validationLevel && entry.options.validationLevel !== "strict")) { blockers.push("INCOMPATIBLE_COLLECTION:" + name); continue; }
    const collection = db.collection(name);
    indexes.set(name, await collection.listIndexes().toArray());
    if (await collection.countDocuments({ $nor: [ADMISSION_VALIDATORS[name]] })) blockers.push("INVALID_RECORD:" + name);
  }
  const plan = planAdmissionIndexes(indexes);
  blockers.push(...plan.incompatible);
  for (const index of ADMISSION_INDEXES) {
    if (!index.unique || !collections.has(index.collection)) continue;
    const key = Object.fromEntries(Object.keys(index.key).map((field) => [field, "$" + field]));
    if (await db.collection(index.collection).aggregate([{ $group: { _id: key, count: { $sum: 1 } } }, {$match: { count: { $gt: 1 } }}, {$limit: 1}]).hasNext())
      blockers.push("DUPLICATE:" + index.name);
  }
  if (!blockers.length && collections.has("admissions")) {
    for await (const admission of db.collection<Admission>("admissions").find()) {
      try {
        if (!/^[a-f0-9]{24}$/.test(admission.userId) || !/^[a-f0-9]{24}$/.test(admission.studentId)) throw new Error();
        const user = await db.collection("users").findOne({ _id: new Types.ObjectId(admission.userId), role: UserRole.STUDENT });
        const profile = await db.collection("student_profiles").findOne({ _id: new Types.ObjectId(admission.studentId), userId: new Types.ObjectId(admission.userId) });
        if (!user || !profile?.courseSnapshot || profile.courseSnapshot.amountMinor !== admission.totalMinor ||
          (profile.courseSnapshot.financialTerms && !isDeepStrictEqual(profile.courseSnapshot.financialTerms, admission.terms)) ||
          (admission.approvedAt && user.verificationStatus !== VerificationStatus.APPROVED)) throw new Error();
        if (admission.terms) validateFinancialTerms(admission.terms, admission.totalMinor);
        let effective = 0;
        for await (const payment of db.collection<Payment>("payments").find({ admissionId: admission._id })) {
          if (payment.userId !== admission.userId || payment.studentId !== admission.studentId) throw new Error();
          effective += payment.effective.amountMinor;
          if (!Number.isSafeInteger(effective)) throw new Error();
        }
        if (effective > admission.totalMinor || (admission.paidMinor === null ? effective !== 0 : effective !== admission.paidMinor)) throw new Error();
        if (admission.paidMinor !== null && profile.payment?.status !== financialSummary(admission.totalMinor, admission.terms, admission.paidMinor).status) throw new Error();
      } catch { blockers.push("INCONSISTENT_ADMISSION_FINANCES"); break; }
    }
  }
  if (!blockers.length && collections.has("payments")) {
    for await (const payment of db.collection<Payment>("payments").find()) {
      const admission = await db.collection<Admission>("admissions").findOne({ _id: payment.admissionId });
      const receipts = db.collection<Receipt>("payment_receipt_assets");
      const corrections = await db.collection<PaymentCorrection>("payment_corrections").find({ paymentId: payment._id }).sort({ revision: 1 }).toArray();
      let previous = payment.original;
      let valid = Boolean(admission && admission.userId === payment.userId && admission.studentId === payment.studentId);
      for (const [offset, correction] of corrections.entries()) {
        valid = valid && correction.admissionId === payment.admissionId && correction.revision === offset + 2 && isDeepStrictEqual(correction.previous, previous);
        previous = correction.corrected;
      }
      valid = valid && payment.revision === corrections.length + 1 && isDeepStrictEqual(previous, payment.effective);
      const originalReceipt = await receipts.findOne({ _id: payment.original.receiptId, attachedTo: payment._id, purpose: "PAYMENT", operationId: payment.operationId, uploaderId: payment.confirmedBy });
      valid = valid && Boolean(originalReceipt && originalReceipt.admissionId === payment.admissionId && originalReceipt.userId === payment.userId && originalReceipt.studentId === payment.studentId);
      for (const correction of corrections) {
        if (correction.previous.receiptId === correction.corrected.receiptId) continue;
        const receipt = await receipts.findOne({ _id: correction.corrected.receiptId, attachedTo: payment._id, purpose: "CORRECTION", operationId: correction.operationId, uploaderId: correction.actorId });
        valid = valid && Boolean(receipt && receipt.admissionId === payment.admissionId && receipt.userId === payment.userId && receipt.studentId === payment.studentId);
      }
      if (!valid) { blockers.push("INCONSISTENT_PAYMENT_HISTORY"); break; }
    }
  }
  if (!blockers.length && (collections.has("student_profiles") || ADMISSION_COLLECTIONS.some((name) => collections.has(name)))) blockers.push(...await inspectAdmissionRelationships(db, collections));
  return { missingCollections, missingIndexes: plan.missing, blockers, ready: !missingCollections.length && !plan.missing.length && !blockers.length };
}

/** Reverse scans cover children that cannot be reached from existing admission or payment parents. */
export async function inspectAdmissionRelationships(db: mongo.Db, collections: ReadonlySet<string>): Promise<string[]> {
  const blockers = new Set<string>();
  const admissions = db.collection<Admission>("admissions");
  const payments = db.collection<Payment>("payments");
  if (collections.has("student_profiles")) {
    for await (const profile of db.collection("student_profiles").find({ "courseSnapshot.financialTerms": { $exists: true } })) {
      const admission = await admissions.findOne({ studentId: profile._id.toString(), userId: profile.userId?.toString() });
      if (!admission || admission.paidMinor === null || !isDeepStrictEqual(admission.terms, profile.courseSnapshot.financialTerms)) blockers.add("MISSING_REVISED_ADMISSION");
    }
  }
  if (collections.has("payment_corrections")) {
    for await (const correction of db.collection<PaymentCorrection>("payment_corrections").find()) {
      const payment = await payments.findOne({ _id: correction.paymentId, admissionId: correction.admissionId });
      if (!payment) blockers.add("ORPHAN_CORRECTION");
      if (await payments.findOne({ admissionId: correction.admissionId, operationId: correction.operationId })) blockers.add("CONFLICTING_FINANCIAL_OPERATION");
    }
  }
  if (collections.has("payment_receipt_assets")) {
    for await (const receipt of db.collection<Receipt>("payment_receipt_assets").find()) {
      const admission = await admissions.findOne({ _id: receipt.admissionId, studentId: receipt.studentId, userId: receipt.userId });
      if (!admission) blockers.add("ORPHAN_RECEIPT_ADMISSION");
      if (receipt.attachedTo) {
        const payment = await payments.findOne({ _id: receipt.attachedTo, admissionId: receipt.admissionId, studentId: receipt.studentId, userId: receipt.userId });
        if (!payment) blockers.add("ORPHAN_ATTACHED_RECEIPT");
        else if (payment.original.receiptId !== receipt._id && !await db.collection<PaymentCorrection>("payment_corrections").findOne({ paymentId: payment._id, "corrected.receiptId": receipt._id })) blockers.add("UNREFERENCED_ATTACHED_RECEIPT");
      }
    }
  }
  if (collections.has("notification_outbox")) {
    for await (const event of db.collection<NotificationEvent>("notification_outbox").find()) {
      const admission = await admissions.findOne({ _id: event.admissionId, userId: event.userId });
      if (!admission || event.revision > admission.revision || event._id !== `${event.admissionId}:${event.revision}:${event.type}`) blockers.add("ORPHAN_NOTIFICATION");
    }
  }
  return [...blockers];
}

export async function assertAdmissionPersistenceReady(enabled: boolean, db: mongo.Db | undefined) {
  if (enabled && (!db || !(await inspectAdmissionPersistence(db)).ready)) throw new Error("Admission persistence prerequisites are missing");
}
