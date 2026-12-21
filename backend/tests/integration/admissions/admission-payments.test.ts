import "../../setup/integration-setup.js";
import mongoose, { Types, mongo } from "mongoose";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import { beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { assertTestDatabase } from "../../setup/test-database.js";
import { MAX_RECEIPT_BYTES } from "../../../src/modules/payments/domain/services/receipt-file-policy.js";
import { jpegReceipt } from "../../fixtures/receipt.fixture.js";
import { terms, total } from "../../fixtures/admission-terms.fixture.js";
import { MongoTransactionManager } from "../../../src/infrastructure/database/mongodb/mongo-transaction-manager.js";
import { AdmissionRepository } from "../../../src/modules/admissions/infrastructure/repositories/admission.repository.js";
import { AdmissionIdentityRepository } from "../../../src/modules/auth/infrastructure/repositories/admission-identity.repository.js";
import { StudentProfileRepository } from "../../../src/modules/students/infrastructure/repositories/student-profile.repository.js";
import { PaymentRepository } from "../../../src/modules/payments/infrastructure/repositories/payment.repository.js";
import { NotificationOutboxRepository } from "../../../src/modules/notifications/infrastructure/notification-outbox.repository.js";
import { AdmissionService } from "../../../src/modules/admissions/application/services/admission.service.js";
import { PaymentService } from "../../../src/modules/payments/application/services/payment.service.js";
import { FakeReceiptStorage } from "../../../src/modules/payments/infrastructure/services/fake-receipt-storage.js";
import { StudentProfileModel } from "../../../src/modules/students/infrastructure/models/student-profile.model.js";
import { UserModel } from "../../../src/modules/auth/infrastructure/models/user.model.js";
import { SessionModel } from "../../../src/modules/auth/infrastructure/models/session.model.js";
import { BcryptPasswordService } from "../../../src/modules/auth/infrastructure/services/bcrypt-password.service.js";
import { AccountStatus, AddressMode, BloodGroup, Gender, RelationType, ResidenceType, PaymentMethod, RegistrationSource,
  StudentPaymentStatus, UserRole, VerificationStatus, CookieName, MasterDataType } from "../../../src/shared/constants/enums/index.js";
import { ADMISSION_COLLECTIONS, ADMISSION_INDEXES, ADMISSION_VALIDATORS } from "../../../src/infrastructure/database/migrations/admissions-migration-indexes.js";
import { diContainer } from "../../../src/di/container.js";
import { DI_TOKENS } from "../../../src/di/tokens.js";
import { registerDependencies } from "../../../src/di/register-dependencies.js";
import { createApp } from "../../../src/app.js";
import { env } from "../../../src/config/env.config.js";
import type { ITokenService } from "../../../src/modules/auth/domain/services/token.service.interface.js";
import { CoursePackageModel } from "../../../src/modules/courses/infrastructure/models/course-package.model.js";
import { CoursePackageRepository } from "../../../src/modules/courses/infrastructure/repositories/course-package.repository.js";
import { createCoursePackageSnapshot } from "../../../src/modules/courses/domain/entities/course-package-snapshot.entity.js";
import { validateCoursePagination } from "../../../src/modules/courses/domain/services/course-package-policy.js";
import type { Receipt } from "../../../src/modules/payments/domain/entities/payment.entity.js";
import type { ICoursePackageSnapshot } from "../../../src/modules/courses/domain/entities/course-package-snapshot.entity.js";

const transactions = new MongoTransactionManager();
const password = "Synthetic-admission-password1";
const receipt = jpegReceipt();

beforeAll(async () => {
  assertTestDatabase();
  registerDependencies();
  const db = mongoose.connection.db!;
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((entry) => entry.name));
  for (const name of ADMISSION_COLLECTIONS) {
    if (!existing.has(name)) await db.createCollection(name, { validator: ADMISSION_VALIDATORS[name], validationAction: "error", validationLevel: "strict" });
  }
  for (const index of ADMISSION_INDEXES) await db.collection(index.collection).createIndex(index.key, { name: index.name, ...(index.unique ? { unique: true } : {}) });
  await StudentProfileModel.createIndexes();
  await CoursePackageModel.createIndexes();
});

async function identity(role: UserRole, verificationStatus: VerificationStatus = VerificationStatus.APPROVED) {
  assertTestDatabase();
  const email = randomUUID() + "@example.test";
  const user = await UserModel.create({ email, phone: null, passwordHash: await new BcryptPasswordService().hash(password), securityVersion: 1,
    role, accountStatus: AccountStatus.ACTIVE, verificationStatus, isEmailVerified: true, isPhoneVerified: false, lastLoginAt: null });
  const sessionId = randomUUID();
  const tokens = diContainer.resolve<ITokenService>(DI_TOKENS.AUTH.TOKEN_SERVICE);
  const refresh = tokens.generateRefreshToken(user.id, sessionId);
  await SessionModel.create({ _id: sessionId, userId: user._id, securityVersion: 1, refreshTokenHash: tokens.hashRefreshToken(refresh.token),
    expiresAt: refresh.expiresAt, revokedAt: null });
  return { userId: user.id, sessionId, securityVersion: 1, email, cookie: CookieName.ACCESS_TOKEN + "=" + tokens.generateAccessToken(user.id, sessionId).token };
}

async function fixture(legacy = false, status = VerificationStatus.PENDING, historicalStatus = StudentPaymentStatus.PENDING) {
  const repository = new AdmissionRepository();
  const identities = new AdmissionIdentityRepository();
  const profiles = new StudentProfileRepository();
  const events = new NotificationOutboxRepository();
  const ledger = new PaymentRepository();
  const storage = new FakeReceiptStorage();
  const admission = new AdmissionService(repository, identities, profiles, events, transactions, true);
  const payments = new PaymentService(ledger, repository, admission, identities, profiles, transactions, storage);
  const student = await identity(UserRole.STUDENT, status);
  const staff = await identity(UserRole.STAFF);
  const admin = await identity(UserRole.SUPER_ADMIN);
  const oid = () => new Types.ObjectId().toHexString();
  const snapshot: ICoursePackageSnapshot = { courseId: oid(), code: "SYNTHETIC", name: "Internal", vehicleClasses: [
    { id: oid(), code: "LMV", name: "Internal" }, { id: oid(), code: "MCWG", name: "Internal" }], includesTheory: true,
    amountMinor: total, currency: "INR", ...(legacy ? {} : { financialTerms: structuredClone(terms) }), version: 1, capturedAt: new Date() };
  const address = { countryId: oid(), mode: AddressMode.MANUAL as const, residenceType: ResidenceType.TOWN,
    addressLine1: "Synthetic", addressLine2: null, addressLine3: null, pincode: "123456",
    stateName: "Tamil Nadu", districtName: "District", subDistrictName: "Subdistrict", localityName: "Locality" };
  await transactions.execute(async (context) => {
    const profile = await profiles.create({ userId: student.userId, originatingDraftId: oid(), courseSnapshot: snapshot,
      payment: { status: legacy ? StudentPaymentStatus.PENDING : StudentPaymentStatus.UNPAID, confirmedByUserId: null, confirmedAt: null },
      registrationSource: RegistrationSource.SELF, registeredBy: null, revision: 1,
      personalDetails: { firstName: "Synthetic", middleName: null, lastName: null, relationshipType: Object.values(RelationType)[0], relatedPersonName: "Parent",
        gender: Object.values(Gender)[0], dateOfBirth: new Date("2000-01-01"), placeOfBirth: null, countryOfBirthId: oid(), qualificationId: oid(),
        bloodGroup: Object.values(BloodGroup)[0], landlineNumber: null, emergencyContactNumber: null, identificationMark1: null, identificationMark2: null },
      presentAddress: { ...address, residenceDuration: { years: 1, months: 0 } }, permanentAddress: address,
      selectedVehicleClassIds: snapshot.vehicleClasses.map((ref) => ref.id),
      registrationProgress: { personalDetailsCompleted: true, addressDetailsCompleted: true, vehicleClassesCompleted: true },
      reviewInformation: { submittedAt: new Date(), assignedReviewerId: null, reviewStartedAt: null, reviewedByUserId: null, reviewedAt: null,
        reviewedRevision: null, rejectionReason: null, history: [] },
    }, context);
    if (!legacy) await admission.initialize(profile.id, student.userId, snapshot, context);
  });
  if (legacy) {
    assertTestDatabase();
    await StudentProfileModel.updateOne({ userId: student.userId }, { $set: { "payment.status": historicalStatus } });
    await admission.configureLegacy(student.userId, terms, "Synthetic historical terms review", admin);
  }
  const row = await repository.findByUser(student.userId);
  if (!row) throw new Error("Missing synthetic admission");
  const id = row._id;
  const input = async (amountMinor: number, uploader = staff, purpose: "PAYMENT" | "CORRECTION" = "PAYMENT") => {
    const operationId = randomUUID();
    const staged = await payments.upload(id, operationId, purpose, uploader, receipt);
    return { operationId, receiptId: staged.id, amountMinor, method: PaymentMethod.CASH as const, paymentDate: new Date().toISOString().slice(0,10) };
  };
  const confirm = async (amount: number) => payments.confirm(id, await input(amount), staff);
  const review = async () => admission.review(id, (await repository.find(id))!.revision, staff, "review");
  return { repository, identities, profiles, events, admission, payments, ledger, storage, student, staff, admin, id, input, confirm, review };
}

function rendezvous(participants: number) {
  let arrived = 0;
  let release!: () => void;
  const ready = new Promise<void>((resolve) => { release = resolve; });
  return async () => {
    if (++arrived > participants) return;
    if (arrived === participants) release();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([ready, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Concurrency barrier timed out")), 4000); })]);
    } finally { clearTimeout(timer); }
  };
}

function synchronizeAdmissionRead(f: Awaited<ReturnType<typeof fixture>>) {
  const original = f.repository.find.bind(f.repository);
  const barrier = rendezvous(2);
  vi.spyOn(f.repository, "find").mockImplementation(async (...args) => {
    const result = await original(...args);
    await barrier();
    return result;
  });
}

describe("Phase 7.6 admission and payment integration", () => {
  it("serializes concurrent review and sufficient payment from distinct actors", async () => {
    const f = await fixture();
    const input = await f.input(500000);
    synchronizeAdmissionRead(f);
    await Promise.allSettled([f.admission.review(f.id, 1, f.admin, "review"), f.payments.confirm(f.id, input, f.staff)]);
    const current = (await f.repository.find(f.id))!;
    if (!current.reviewedAt) await f.admission.review(f.id, current.revision, f.admin, "review");
    expect(await f.admission.own(f.student.userId)).toMatchObject({ verificationStatus: VerificationStatus.APPROVED, paidMinor: 500000 });
    expect(await mongoose.connection.db!.collection("notification_outbox").countDocuments({ type: "ADMISSION_APPROVED" })).toBe(1);
    expect(await f.ledger.list(f.id, 1, 10)).toHaveLength(1);
  });

  it("serializes concurrent rejection and payment", async () => {
    const f = await fixture();
    const input = await f.input(200000);
    synchronizeAdmissionRead(f);
    await Promise.allSettled([f.admission.review(f.id, 1, f.admin, "reject", "Synthetic rejection"), f.payments.confirm(f.id, input, f.staff)]);
    const current = (await f.repository.find(f.id))!;
    if ((await f.identities.find(f.student.userId))?.verificationStatus !== VerificationStatus.REJECTED) await f.admission.review(f.id, current.revision, f.admin, "reject", "Synthetic rejection");
    const ledger = await f.ledger.list(f.id, 1, 10);
    expect(await f.admission.own(f.student.userId)).toMatchObject({ verificationStatus: VerificationStatus.REJECTED, paidMinor: ledger.reduce((sum, entry) => sum + entry.effective.amountMinor, 0) });
    expect(await mongoose.connection.db!.collection("notification_outbox").countDocuments({ type: "ADMISSION_REJECTED" })).toBe(1);
  });

  it("serializes concurrent correction and additional payment", async () => {
    const f = await fixture();
    const previous = await f.confirm(500000);
    const correction = { ...await f.input(300000, f.admin, "CORRECTION"), expectedRevision: 1, reason: "Synthetic correction" };
    const next = await f.input(100000);
    synchronizeAdmissionRead(f);
    await Promise.all([f.payments.correct(previous.id, correction, f.admin), f.payments.confirm(f.id, next, f.staff)]);
    expect((await f.repository.find(f.id))?.paidMinor).toBe(400000);
    expect(await f.ledger.corrections(previous.id, 1, 10)).toHaveLength(1);
    expect(await f.ledger.list(f.id, 1, 10)).toHaveLength(2);
  });

  it("deduplicates concurrent identical payments", async () => {
    const f = await fixture();
    const input = await f.input(100000);
    const authorize = f.identities.authorize.bind(f.identities);
    const barrier = rendezvous(2);
    vi.spyOn(f.identities, "authorize").mockImplementation(async (...args) => { await barrier(); return authorize(...args); });
    const results = await Promise.all([f.payments.confirm(f.id, input, f.staff), f.payments.confirm(f.id, input, f.staff)]);
    expect(results[0]).toEqual(results[1]);
    expect((await f.repository.find(f.id))?.paidMinor).toBe(100000);
    expect(await f.ledger.list(f.id, 1, 10)).toHaveLength(1);
    expect(await mongoose.connection.db!.collection("notification_outbox").countDocuments({ type: "PAYMENT_CONFIRMED" })).toBe(1);
  });

  it("deduplicates concurrent identical corrections", async () => {
    const f = await fixture();
    const payment = await f.confirm(500000);
    const correction = { ...await f.input(300000, f.admin, "CORRECTION"), expectedRevision: 1, reason: "Synthetic" };
    const authorize = f.identities.authorize.bind(f.identities);
    const barrier = rendezvous(2);
    vi.spyOn(f.identities, "authorize").mockImplementation(async (...args) => { await barrier(); return authorize(...args); });
    const results = await Promise.all([f.payments.correct(payment.id, correction, f.admin), f.payments.correct(payment.id, correction, f.admin)]);
    expect(results[0]).toEqual(results[1]);
    expect((await f.repository.find(f.id))?.paidMinor).toBe(300000);
    expect(await f.ledger.corrections(payment.id, 1, 10)).toHaveLength(1);
  });

  it("retries a transient transaction callback without duplicate records", async () => {
    const f = await fixture();
    const input = await f.input(100000);
    const error = new mongo.MongoServerError({ message: "Synthetic transient failure", code: 112 });
    error.addErrorLabel("TransientTransactionError");
    const append = vi.spyOn(f.events, "append").mockRejectedValueOnce(error);
    await f.payments.confirm(f.id, input, f.staff);
    expect(append).toHaveBeenCalledTimes(2);
    expect(await f.ledger.list(f.id, 1, 10)).toHaveLength(1);
    expect((await f.repository.find(f.id))?.paidMinor).toBe(100000);
    expect(await mongoose.connection.db!.collection("notification_outbox").countDocuments({ type: "PAYMENT_CONFIRMED" })).toBe(1);
  });

  it("rejects a payment when its actor session is revoked before transactional authorization", async () => {
    const f = await fixture();
    const input = await f.input(100000);
    const authorize = f.identities.authorize.bind(f.identities);
    vi.spyOn(f.identities, "authorize").mockImplementationOnce(async (...args) => {
      await SessionModel.updateOne({ _id: f.staff.sessionId }, { $set: { revokedAt: new Date() } });
      return authorize(...args);
    });
    await expect(f.payments.confirm(f.id, input, f.staff)).rejects.toThrow();
    expect(await f.ledger.list(f.id, 1, 10)).toEqual([]);
    expect((await f.ledger.receipt(input.receiptId))?.attachedTo).toBeNull();
  });

  it("rolls back canonical approval, profile review and money on activation event failure", async () => {
    const f = await fixture();
    await f.review();
    const before = await f.profiles.findByUserId(f.student.userId);
    const input = await f.input(500000);
    vi.spyOn(f.events, "append").mockRejectedValueOnce(new Error("Synthetic activation failure"));
    await expect(f.payments.confirm(f.id, input, f.staff)).rejects.toThrow();
    expect(await f.identities.find(f.student.userId)).toMatchObject({ verificationStatus: VerificationStatus.UNDER_REVIEW });
    expect(await f.profiles.findByUserId(f.student.userId)).toEqual(before);
    expect((await f.repository.find(f.id))?.paidMinor).toBe(0);
    expect(await f.ledger.list(f.id, 1, 10)).toEqual([]);
    expect((await f.ledger.receipt(input.receiptId))?.attachedTo).toBeNull();
  });

  it("requires revised terms for activation, preserves the fenced snapshot and excludes pricing from registration choices", async () => {
    const f = await fixture();
    const courses = new CoursePackageRepository(true);
    const ids = [new Types.ObjectId().toHexString(), new Types.ObjectId().toHexString()];
    const refs = ids.map((id, index) => ({ id, code: index === 0 ? "LMV" : "MCWG", name: "Synthetic", type: MasterDataType.VEHICLE_CLASS, isActive: true }));
    const base = { code: "SYNTHETIC", name: "Synthetic", vehicleClassIds: ids, includesTheory: true, amountMinor: total };
    const legacy = await transactions.execute((context) => courses.create({ ...base, code: "LEGACY" }, f.admin.userId, new Date(), context));
    const condition = (id: string, expectedVersion: number) => ({ id, expectedVersion, updatedByUserId: f.admin.userId, updatedAt: new Date() });
    await expect(transactions.execute((context) => courses.activate(condition(legacy.id, legacy.version), context))).rejects.toThrow();
    const course = await transactions.execute((context) => courses.create({ ...base, financialTerms: terms }, f.admin.userId, new Date(), context));
    const active = await transactions.execute((context) => courses.activate(condition(course.id, course.version), context));
    if (!active) throw new Error("Missing activated course");
    const snapshot = await transactions.execute(async (context) => {
      const fenced = await courses.fenceForSubmission(active.id, active.version, context);
      if (!fenced) throw new Error("Missing fenced course");
      return createCoursePackageSnapshot(fenced, refs, new Date());
    });
    const choices = await courses.listRegistrationChoices(ids, validateCoursePagination(1, 10), new Map(refs.map((ref) => [ref.id, ref.code])));
    expect(choices.items).toEqual([{ id: active.id, version: active.version, vehicleClassIds: ids, includesTheory: true }]);
    await transactions.execute((context) => courses.update(condition(active.id, active.version), { amountMinor: total + 100, financialTerms: { ...terms, installments: [...terms.installments.slice(0, 2), { completedSessions: 45, amountMinor: 350100 }] } }, context));
    expect(snapshot.amountMinor).toBe(total);
    expect(snapshot.financialTerms).toEqual(terms);
    expect(await courses.findById(active.id)).toMatchObject({ amountMinor: total + 100, version: active.version + 1 });
  });
  it("records review before advance and activates atomically on sufficient staff payment", async () => {
    const f = await fixture();
    expect(await f.review()).toMatchObject({ verificationStatus: VerificationStatus.UNDER_REVIEW });
    await f.confirm(200000);
    expect(await f.admission.own(f.student.userId)).toMatchObject({ verificationStatus: VerificationStatus.UNDER_REVIEW, paidMinor: 200000 });
    await f.confirm(300000);
    expect(await f.admission.own(f.student.userId)).toMatchObject({ verificationStatus: VerificationStatus.APPROVED, paidMinor: 500000, remainingMinor: 1150000 });
    expect(await mongoose.connection.db!.collection("notification_outbox").countDocuments({ type: "ADMISSION_APPROVED" })).toBe(1);
  });
  it("payment first does not approve until successful review", async () => {
    const f = await fixture();
    await f.confirm(500000);
    expect(await f.admission.own(f.student.userId)).toMatchObject({ verificationStatus: VerificationStatus.PENDING });
    expect(await f.review()).toMatchObject({ verificationStatus: VerificationStatus.APPROVED });
  });
  it("rejects unauthorized review and missing document gate", async () => {
    const f = await fixture();
    await expect(f.admission.review(f.id, 1, f.student, "review")).rejects.toThrow();
    const disabled = new AdmissionService(f.repository, f.identities, f.profiles, f.events, transactions, false);
    await expect(disabled.review(f.id, 1, f.staff, "review")).rejects.toThrow();
    expect((await f.repository.find(f.id))?.reviewedAt).toBeNull();
  });
  it("rejects invalid or missing receipts and overpayment", async () => {
    const f = await fixture();
    await expect(f.payments.upload(f.id, randomUUID(), "PAYMENT", f.staff, Buffer.from("invalid"))).rejects.toThrow();
    await expect(f.payments.confirm(f.id, { ...await f.input(1), receiptId: randomUUID() }, f.staff)).rejects.toThrow();
    await expect(f.confirm(total + 1)).rejects.toThrow();
    expect(await f.ledger.list(f.id, 1, 10)).toEqual([]);
  });
  it("deduplicates identical requests and rejects conflicting operations", async () => {
    const f = await fixture();
    const input = await f.input(100000);
    const first = await f.payments.confirm(f.id, input, f.staff);
    expect(await f.payments.confirm(f.id, input, f.staff)).toEqual(first);
    await expect(f.payments.confirm(f.id, { ...input, amountMinor: 200000 }, f.staff)).rejects.toThrow();
    expect(await mongoose.connection.db!.collection("payments").countDocuments()).toBe(1);
    expect(await mongoose.connection.db!.collection("notification_outbox").countDocuments({ type: "PAYMENT_CONFIRMED" })).toBe(1);
  });
  it.each([StudentPaymentStatus.PENDING, StudentPaymentStatus.CONFIRMED])("preserves legacy approved status and unknown historical payment totals without reconciliation (%s)", async (historicalStatus) => {
    const f = await fixture(true, VerificationStatus.APPROVED, historicalStatus);
    const original = await f.repository.find(f.id);
    expect(original).toMatchObject({ totalMinor: total, paidMinor: null, termsConfiguredBy: f.admin.userId });
    await expect(f.review()).rejects.toThrow();
    await expect(f.confirm(100000)).rejects.toThrow();
    await expect(f.payments.confirm(f.id, { amountMinor: 100000, operationId: randomUUID(), receiptId: randomUUID(), method: PaymentMethod.CASH, paymentDate: new Date().toISOString().slice(0, 10) }, f.staff)).rejects.toThrow();
    expect(await f.repository.find(f.id)).toMatchObject({ totalMinor: total, terms, paidMinor: null, revision: 1 });
    expect(await f.admission.own(f.student.userId)).toMatchObject({ verificationStatus: VerificationStatus.APPROVED, approvalOrigin: "HISTORICAL", financialStateKnown: false, classEligible: false });
    expect(await StudentProfileModel.findOne({ userId: f.student.userId }).select("+payment").lean()).toMatchObject({ payment: { status: historicalStatus } });
    expect(await f.ledger.list(f.id, 1, 10)).toEqual([]);
    diContainer.registerInstance(DI_TOKENS.ADMISSIONS.SERVICE, f.admission);
    diContainer.registerInstance(DI_TOKENS.ADMISSIONS.PAYMENTS, f.payments);
    const result = await request(createApp(diContainer, true, false, true)).post(env.API_PREFIX + "/admissions/" + f.id + "/reconcile-zero").set("Origin", new URL(env.CLIENT_URL).origin).set("Cookie", f.admin.cookie).send({ revision: 1, verifiedNoPriorPayments: true, reason: "Synthetic" });
    expect(result.status).toBe(404);
  });
  it("accepts documented UPI proof and full early payment", async () => {
    const f = await fixture();
    await f.review();
    const input = await f.input(total);
    await f.payments.confirm(f.id, { ...input, method: PaymentMethod.UPI }, f.staff);
    expect(await f.admission.own(f.student.userId)).toMatchObject({ verificationStatus: VerificationStatus.APPROVED, paidMinor: total, remainingMinor: 0, classEligible: true });
  });
  it("does not attach receipts after expiry", async () => {
    const f = await fixture();
    const input = await f.input(100000);
    assertTestDatabase();
    await mongoose.connection.db!.collection<Receipt>("payment_receipt_assets").updateOne({ _id: input.receiptId }, { $set: { expiresAt: new Date(0) } });
    await expect(f.payments.confirm(f.id, input, f.staff)).rejects.toThrow();
    expect((await f.ledger.receipt(input.receiptId))?.attachedTo).toBeNull();
  });
  it("leaves no financial records on private provider failure", async () => {
    const f = await fixture();
    vi.spyOn(f.storage, "upload").mockRejectedValueOnce(new Error("Synthetic provider failure"));
    await expect(f.input(100000)).rejects.toThrow();
    expect(await mongoose.connection.db!.collection("payment_receipt_assets").countDocuments()).toBe(0);
    expect((await f.repository.find(f.id))?.paidMinor).toBe(0);
  });
  it("serializes concurrent payments against the outstanding balance", async () => {
    const f = await fixture();
    const first = await f.input(1000000);
    const second = await f.input(1000000);
    const results = await Promise.allSettled([f.payments.confirm(f.id, first, f.staff), f.payments.confirm(f.id, second, f.staff)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect((await f.repository.find(f.id))?.paidMinor).toBe(1000000);
    expect(await mongoose.connection.db!.collection("payments").countDocuments()).toBe(1);
  });
  it("rolls back ledger, receipt and finances when event persistence fails", async () => {
    const f = await fixture();
    const input = await f.input(100000);
    vi.spyOn(f.events, "append").mockRejectedValueOnce(new Error("Synthetic failure"));
    await expect(f.payments.confirm(f.id, input, f.staff)).rejects.toThrow();
    expect((await f.repository.find(f.id))?.paidMinor).toBe(0);
    expect((await f.ledger.receipt(input.receiptId))?.attachedTo).toBeNull();
    expect(await mongoose.connection.db!.collection("payments").countDocuments()).toBe(0);
  });
  it("rejects receipt ownership, cross-admission attachment and duplicate receipt consumption", async () => {
    const f = await fixture();
    const other = await fixture();
    const input = await f.input(100000);
    await expect(f.payments.confirm(f.id, input, f.admin)).rejects.toThrow();
    await expect(f.payments.confirm(other.id, input, f.staff)).rejects.toThrow();
    await f.payments.confirm(f.id, input, f.staff);
    await expect(f.payments.confirm(f.id, { ...input, operationId: randomUUID() }, f.staff)).rejects.toThrow();
    await expect(f.payments.retrieve(input.receiptId, other.student.userId)).rejects.toThrow();
    expect(await f.payments.retrieve(input.receiptId, f.student.userId)).toMatch(/^https:/);
  });
  it("rejects staff corrections and requires replacement proof for an amount change", async () => {
    const f = await fixture();
    const payment = await f.confirm(500000);
    const input = await f.input(200000, f.admin, "CORRECTION");
    await expect(f.payments.correct(payment.id, { ...input, expectedRevision: 1, reason: "Synthetic correction" }, f.staff)).rejects.toThrow();
    await expect(f.payments.correct(payment.id, { ...input, receiptId: payment.receiptId, expectedRevision: 1, reason: "Synthetic correction" }, f.admin)).rejects.toThrow();
    await expect(f.payments.correct(payment.id, { ...input, expectedRevision: 1, reason: "" }, f.admin)).rejects.toThrow();
  });
  it("preserves admission and original payment after correction below advance, then restores payment eligibility", async () => {
    const f = await fixture();
    await f.review();
    const payment = await f.confirm(500000);
    const input = await f.input(300000, f.admin, "CORRECTION");
    const correction = { ...input, expectedRevision: 1, reason: "Synthetic correction" };
    const result = await f.payments.correct(payment.id, correction, f.admin);
    expect(await f.payments.correct(payment.id, correction, f.admin)).toEqual(result);
    expect(await f.admission.own(f.student.userId)).toMatchObject({ verificationStatus: VerificationStatus.APPROVED, paidMinor: 300000, shortfallMinor: 200000, classEligible: false });
    expect(await f.ledger.find(payment.id)).toMatchObject({ original: { amountMinor: 500000, receiptId: payment.receiptId }, effective: { amountMinor: 300000, receiptId: input.receiptId } });
    expect(await f.ledger.corrections(payment.id, 1, 10)).toHaveLength(1);
    await f.confirm(200000);
    expect(await f.admission.own(f.student.userId)).toMatchObject({ verificationStatus: VerificationStatus.APPROVED, classEligible: true });
    expect(await mongoose.connection.db!.collection("notification_outbox").countDocuments({ type: "CLASS_PAYMENT_RESTORED" })).toBe(1);
  });
  it("requires audited rejection and reopening, preserves money, requires fresh review", async () => {
    const f = await fixture();
    await f.confirm(500000);
    const revision = (await f.repository.find(f.id))!.revision;
    await expect(f.admission.review(f.id, revision, f.staff, "reject", "")).rejects.toThrow();
    const staged = await f.input(1);
    await f.admission.review(f.id, revision, f.staff, "reject", "Synthetic reason");
    await expect(f.payments.confirm(f.id, staged, f.staff)).rejects.toThrow();
    await expect(f.admission.review(f.id, revision + 1, f.staff, "reopen", "Synthetic reason")).rejects.toThrow();
    await f.admission.review(f.id, revision + 1, f.admin, "reopen", "Synthetic reconsideration");
    expect(await f.admission.own(f.student.userId)).toMatchObject({ verificationStatus: VerificationStatus.PENDING, paidMinor: 500000 });
    expect(await f.review()).toMatchObject({ verificationStatus: VerificationStatus.APPROVED });
    expect((await f.repository.find(f.id))?.history).toEqual(expect.arrayContaining([expect.objectContaining({ action: "REJECTED", reason: "Synthetic reason" })]));
  });
  it("authorizes target and receipt purpose before multipart processing and enforces exact upload limit", async () => {
    const f = await fixture();
    diContainer.registerInstance(DI_TOKENS.ADMISSIONS.SERVICE, f.admission);
    diContainer.registerInstance(DI_TOKENS.ADMISSIONS.PAYMENTS, f.payments);
    const app = createApp(diContainer, true, false, true);
    const origin = new URL(env.CLIENT_URL).origin;
    const path = env.API_PREFIX + "/admissions/" + f.id + "/payment-receipts";
    const issue = async (cookie: string, purpose: "PAYMENT" | "CORRECTION", bytes: Buffer, url = path) => {
      try {
        return await request(app).post(url + "?purpose=" + purpose).set("Origin", origin).set("Cookie", cookie)
          .field("operationId", randomUUID()).field("purpose", purpose).attach("receipt", bytes, "receipt.jpg");
      } catch (error) {
        throw new Error(`Receipt ${purpose} request failed for ${bytes.length} bytes`, { cause: error });
      }
    };
    expect((await issue("", "PAYMENT", receipt)).status).toBe(401);
    expect((await issue(f.student.cookie, "PAYMENT", receipt)).status).toBe(403);
    // A rejected streaming upload can reset while a client is still sending its body.
    // Send headers only to prove authorization completes before any multipart bytes are needed.
    const upload = vi.spyOn(f.payments, "upload");
    const server = app.listen(0, "127.0.0.1");
    try {
      await once(server, "listening");
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Missing synthetic HTTP listener");
      const status = await new Promise<number>((resolve, reject) => {
        const pending = httpRequest({ hostname: "127.0.0.1", port: address.port, method: "POST",
          path: path + "?purpose=CORRECTION", headers: { Origin: origin, Cookie: f.staff.cookie,
            "Content-Type": "multipart/form-data; boundary=synthetic", "Content-Length": MAX_RECEIPT_BYTES + 1024 } }, (response) => {
          response.resume();
          response.once("end", () => {
            resolve(response.statusCode ?? 0);
            pending.destroy();
          });
          response.once("error", reject);
        });
        pending.once("error", reject);
        pending.setTimeout(4000, () => pending.destroy(new Error("Pre-upload authorization response timed out")));
        pending.flushHeaders();
      });
      expect(status).toBe(403);
      expect(upload).not.toHaveBeenCalled();
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
    expect((await issue(f.staff.cookie, "CORRECTION", receipt)).status).toBe(403);
    expect(upload).not.toHaveBeenCalled();
    expect((await issue(f.staff.cookie, "PAYMENT", receipt, env.API_PREFIX + "/admissions/" + randomUUID() + "/payment-receipts")).status).toBe(404);
    expect((await issue(f.staff.cookie, "PAYMENT", receipt)).status).toBe(201);
    expect((await issue(f.staff.cookie, "PAYMENT", jpegReceipt(MAX_RECEIPT_BYTES))).status).toBe(201);
    expect((await issue(f.staff.cookie, "PAYMENT", jpegReceipt(MAX_RECEIPT_BYTES + 1))).status).toBe(413);
    expect((await issue(f.staff.cookie, "PAYMENT", Buffer.from("unsupported"))).status).toBe(400);
  });

  it("rejects cross-admission, expired and consumed receipts through HTTP confirmation", async () => {
    const f = await fixture();
    const other = await fixture();
    const input = await f.input(100000);
    const expired = await f.input(100000);
    assertTestDatabase();
    await mongoose.connection.db!.collection<Receipt>("payment_receipt_assets").updateOne({ _id: expired.receiptId }, { $set: { expiresAt: new Date(0) } });
    diContainer.registerInstance(DI_TOKENS.ADMISSIONS.SERVICE, f.admission);
    diContainer.registerInstance(DI_TOKENS.ADMISSIONS.PAYMENTS, f.payments);
    const app = createApp(diContainer, true, false, true);
    const confirm = (id: string, body: typeof input) => request(app).post(env.API_PREFIX + "/admissions/" + id + "/payments")
      .set("Origin", new URL(env.CLIENT_URL).origin).set("Cookie", f.staff.cookie).send(body);
    expect((await confirm(other.id, input)).status).toBe(400);
    expect((await confirm(f.id, expired)).status).toBe(400);
    expect((await confirm(f.id, input)).status).toBe(201);
    expect((await confirm(f.id, { ...input, operationId: randomUUID() })).status).toBe(400);
    expect(await f.ledger.list(f.id, 1, 10)).toHaveLength(1);
    expect(await f.ledger.list(other.id, 1, 10)).toEqual([]);
  });
  it("enforces owner and staff receipt access at both HTTP retrieval routes", async () => {
    const f = await fixture();
    const other = await identity(UserRole.STUDENT, VerificationStatus.PENDING);
    const unapproved = await identity(UserRole.STAFF, VerificationStatus.PENDING);
    const payment = await f.confirm(100000);
    diContainer.registerInstance(DI_TOKENS.ADMISSIONS.SERVICE, f.admission);
    diContainer.registerInstance(DI_TOKENS.ADMISSIONS.PAYMENTS, f.payments);
    const app = createApp(diContainer, true, false, true);
    for (const path of ["/payments/" + payment.id + "/receipt", "/payment-receipts/" + payment.receiptId]) {
      expect((await request(app).get(env.API_PREFIX + path).set("Cookie", other.cookie)).status).toBe(404);
      expect((await request(app).get(env.API_PREFIX + path).set("Cookie", unapproved.cookie)).status).toBe(404);
      for (const authorized of [f.student, f.staff, f.admin]) {
        const response = await request(app).get(env.API_PREFIX + path).set("Cookie", authorized.cookie);
        expect(response.status).toBe(303);
        expect(response.headers.location).toMatch(/^https:\/\/receipt\.invalid\//);
      }
    }
  });
  it("allows rejected Student login and own status but denies administrative and Master Data routes", async () => {
    const f = await fixture();
    await f.admission.review(f.id, 1, f.staff, "reject", "Synthetic public reason");
    diContainer.registerInstance(DI_TOKENS.ADMISSIONS.SERVICE, f.admission);
    diContainer.registerInstance(DI_TOKENS.ADMISSIONS.PAYMENTS, f.payments);
    const app = createApp(diContainer, true, false, true);
    const prefix = env.API_PREFIX;
    const origin = new URL(env.CLIENT_URL).origin;
    expect((await request(app).post(prefix + "/auth/login").set("Origin", origin).send({ email: f.student.email, password })).status).toBe(200);
    const status = await request(app).get(prefix + "/students/me/admission").set("Cookie", f.student.cookie);
    expect(status.status).toBe(200);
    expect(status.body.data).toMatchObject({ verificationStatus: VerificationStatus.REJECTED, rejectionReason: "Synthetic public reason" });
    expect((await request(app).get(prefix + "/admissions/" + f.id).set("Cookie", f.student.cookie)).status).toBe(403);
    expect((await request(app).get(prefix + "/master-data/qualifications").set("Cookie", f.student.cookie)).status).toBe(403);
    expect((await request(app).get(prefix + "/admissions/" + f.id).set("Cookie", f.staff.cookie)).status).toBe(200);
    expect((await request(createApp(diContainer, true, false, false)).get(prefix + "/students/me/admission").set("Cookie", f.student.cookie)).status).toBe(404);
  });
});
