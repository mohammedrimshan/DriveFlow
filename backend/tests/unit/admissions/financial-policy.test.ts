import { describe, expect, it, vi } from "vitest";
import type { mongo } from "mongoose";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import * as courseReadiness from "../../../src/infrastructure/database/migrations/courses-migration-indexes.js";
import * as registrationReadiness from "../../../src/infrastructure/database/migrations/students-v2-migration.js";
import { parseAdmissionMigrationArguments, runAdmissionsMigration } from "../../../src/infrastructure/database/migrations/admissions-migration-runner.js";
import { validateFinancialTerms, checkTrainingReferences, immutableFinancialTerms } from "../../../src/modules/courses/domain/services/course-financial-terms.js";
import { financialSummary, recordAmount } from "../../../src/modules/payments/domain/services/payment-eligibility.js";
import { validateReceiptFile, MAX_RECEIPT_BYTES } from "../../../src/modules/payments/domain/services/receipt-file-policy.js";
import { StudentPaymentStatus } from "../../../src/shared/constants/enums/index.js";
import { inspectAdmissionPersistence, inspectAdmissionRelationships, planAdmissionIndexes, ADMISSION_INDEXES, ADMISSION_VALIDATORS } from "../../../src/infrastructure/database/migrations/admissions-migration-indexes.js";

import { jpegReceipt, pngReceipt, pdfReceipt } from "../../fixtures/receipt.fixture.js";
import { rejectRevisedAdmissionsForLegacyApply } from "../../../src/infrastructure/database/migrations/admissions-compatibility.js";
import { DI_TOKENS } from "../../../src/di/tokens.js";
import { assertAdmissionFeatureConfiguration, registerDependencies } from "../../../src/di/register-dependencies.js";
import { registerAdmissionDependencies } from "../../../src/di/modules/admissions.di.js";
import { parsePrivateCloudinaryConfig } from "../../../src/infrastructure/cloudinary/cloudinary.config.js";
import { diContainer } from "../../../src/di/container.js";
import { terms, total } from "../../fixtures/admission-terms.fixture.js";
const completed = { car: 10, motorcycle: 4, hPractice: 1 };
describe("Phase 7.6 financial policy", () => {
  it("accepts complete illustrative financial terms", () => { expect(validateFinancialTerms(terms, total)).toEqual(terms); });
  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, 1650001])("rejects an invalid advance %s", (minimumAdvanceMinor) => {
    expect(() => validateFinancialTerms({ ...terms, minimumAdvanceMinor }, total)).toThrow();
  });
  it("rejects inconsistent installment totals", () => { expect(() => validateFinancialTerms({ ...terms, installments: [] }, total)).toThrow(); });
  it("rejects reversed milestones", () => { expect(() => validateFinancialTerms({ ...terms, installments: [...terms.installments].reverse() }, total)).toThrow(); });
  it("rejects thresholds beyond total configured sessions", () => { expect(() => validateFinancialTerms({ ...terms, installments: [{ completedSessions: 56, amountMinor: 1150000 }] }, total)).toThrow(); });
  it("allows full payment at admission", () => { expect(validateFinancialTerms({ ...terms, minimumAdvanceMinor: total, installments: [] }, total).minimumAdvanceMinor).toBe(total); });
  it("permits license-only limited practice but rejects class installments", () => {
    expect(validateFinancialTerms({ ...terms, mode: "LICENSE_ONLY", installments: [] }, total).car.count).toBe(25);
    expect(() => validateFinancialTerms({ ...terms, mode: "LICENSE_ONLY" }, total)).toThrow();
  });
  it("requires canonical motorcycle and car references", () => {
    expect(() => checkTrainingReferences(terms, ["LMV", "MC"])).toThrow();
    expect(() => checkTrainingReferences(terms, ["LMV", "MCWG"])).not.toThrow();
  });
  it("blocks the exact combined session milestone", () => {
    expect(financialSummary(total, terms, 700000, completed)).toMatchObject({ requiredMinor: 900000, shortfallMinor: 200000, classEligible: false, remainingMinor: 950000 });
  });
  it("supports early and full payments", () => {
    expect(financialSummary(total, terms, 1300000, completed).classEligible).toBe(true);
    expect(financialSummary(total, terms, total, { car: 25, hPractice: 5, motorcycle: 25 })).toMatchObject({ classEligible: true, status: StudentPaymentStatus.PAID, remainingMinor: 0 });
  });
  it("blocks paid-below-advance regardless of class progress", () => { expect(financialSummary(total, terms, 100000).classEligible).toBe(false); });
  it("blocks license-only driving tests until fully paid", () => {
    const license = { ...terms, mode: "LICENSE_ONLY" as const, installments: [] };
    expect(financialSummary(total, license, 500000).drivingTestEligible).toBe(false);
    expect(financialSummary(total, license, total).drivingTestEligible).toBe(true);
  });
  it("does not invent unknown historical payment totals", () => { expect(financialSummary(total, terms, null)).toMatchObject({ financialStateKnown: false, paidMinor: null, classEligible: false, drivingTestEligible: false }); });
  it("reminds two sessions before an unpaid milestone only", () => {
    const progress = { car: 10, hPractice: 0, motorcycle: 3 };
    expect(financialSummary(total, terms, 500000, progress).reminderMilestones).toEqual([15]);
    expect(financialSummary(total, terms, 900000, progress).reminderMilestones).toEqual([]);
  });
  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER, 1650001])("rejects invalid payment %s", (amount) => {
    expect(() => recordAmount(total, 0, amount)).toThrow();
  });
  it("calculates a correction against the previous effective amount", () => { expect(recordAmount(total, 900000, 200000, 400000)).toBe(700000); });
  it("validates actual receipt signatures and the maximum size", () => {
    expect(validateReceiptFile(jpegReceipt())).toBe("jpg");
    expect(validateReceiptFile(pdfReceipt)).toBe("pdf");
    expect(validateReceiptFile(pngReceipt)).toBe("png");
    expect(validateReceiptFile(jpegReceipt(MAX_RECEIPT_BYTES))).toBe("jpg");
    expect(() => validateReceiptFile(Buffer.from("fake.jpg"))).toThrow();
    expect(() => validateReceiptFile(Buffer.alloc(MAX_RECEIPT_BYTES + 1))).toThrow();
  });
  it.each([Buffer.from([255,216,255,255,217]), pngReceipt.subarray(0, -1), Buffer.from("%PDF-1.7\n%%EOF")])("rejects truncated receipt structures", (bytes) => {
    expect(() => validateReceiptFile(bytes)).toThrow();
  });
  it("locks deep copies of all registration terms", () => {
    const source = structuredClone(terms);
    const snapshot = immutableFinancialTerms(source, total);
    source.car.count = 1;
    source.installments[0].amountMinor = 1;
    expect(snapshot.car.count).toBe(25);
    expect(snapshot.installments[0].amountMinor).toBe(400000);
    expect(Object.isFrozen(snapshot.installments[0])).toBe(true);
  });
  it("rejects unauthorized migration apply and accepts a confirmed dry-run", () => {
    const target = ["--database", "driveflow_test", "--confirm-database", "driveflow_test", "--replica-set", "rs0"];
    expect(parseAdmissionMigrationArguments(["--mode", "dry-run", ...target]).mode).toBe("dry-run");
    expect(() => parseAdmissionMigrationArguments(["--mode", "apply", ...target])).toThrow();
  });
  it("plans missing collections without writes in dry-run and verify", async () => {
    vi.spyOn(courseReadiness, "assertCoursePersistenceReady").mockResolvedValue();
    vi.spyOn(registrationReadiness, "assertMobileRegistrationReady").mockResolvedValue();
    const createCollection = vi.fn();
    const collection = vi.fn();
    const db = { databaseName: "driveflow_test", command: async () => ({ setName: "rs0", isWritablePrimary: true, maxWireVersion: 21, logicalSessionTimeoutMinutes: 30 }),
      listCollections: () => ({ toArray: async () => [] }), createCollection, collection } as unknown as mongo.Db;
    for (const mode of ["dry-run", "verify"] as const) {
      const result = await runAdmissionsMigration(db, { mode, database: "driveflow_test", replicaSet: "rs0" });
      expect(result).toMatchObject({ ready: false, blockers: [], missingIndexes: ADMISSION_INDEXES });
      expect(result.missingCollections).toHaveLength(5);
    }
    expect(createCollection).not.toHaveBeenCalled();
    expect(collection).not.toHaveBeenCalled();
  });
  it("rejects an apply request without explicit authorization before topology access", async () => {
    const command = vi.fn();
    const db = { databaseName: "driveflow_test", command } as unknown as mongo.Db;
    await expect(runAdmissionsMigration(db, { mode: "apply", database: "driveflow_test", replicaSet: "rs0" })).rejects.toThrow();
    expect(command).not.toHaveBeenCalled();
  });
  it("rejects revised Course and Student snapshot records even without financial collections", async () => {
    for (const collectionName of ["course_packages", "student_profiles"]) {
      const countDocuments = vi.fn().mockResolvedValue(1);
      const db = { listCollections: () => ({ toArray: async () => [{ name: collectionName }] }), collection: () => ({ countDocuments }) } as unknown as mongo.Db;
      await expect(rejectRevisedAdmissionsForLegacyApply(db)).rejects.toThrow();
      expect(countDocuments).toHaveBeenCalledTimes(1);
    }
  });

  it("detects orphaned corrections, attached receipts, revised snapshots and notifications", async () => {
    const rows: Record<string, object[]> = {
      student_profiles: [{ _id: "student", userId: "user", courseSnapshot: { financialTerms: terms } }],
      payment_corrections: [{ paymentId: "missing", admissionId: "missing", operationId: "operation" }],
      payment_receipt_assets: [{ _id: "receipt", admissionId: "missing", studentId: "student", userId: "user", attachedTo: "missing" }],
      notification_outbox: [{ admissionId: "missing", userId: "user", revision: 1 }],
    };
    const db = { collection: (name: string) => ({ find: () => rows[name] ?? [], findOne: async () => null }) } as unknown as mongo.Db;
    expect(await inspectAdmissionRelationships(db, new Set(Object.keys(rows)))).toEqual(expect.arrayContaining(["MISSING_REVISED_ADMISSION", "ORPHAN_CORRECTION", "ORPHAN_ATTACHED_RECEIPT", "ORPHAN_RECEIPT_ADMISSION", "ORPHAN_NOTIFICATION"]));
  });

  it.each(["identity", "aggregate"] as const)("rejects inconsistent admission %s without modifying data", async (defect) => {
    vi.spyOn(courseReadiness, "assertCoursePersistenceReady").mockResolvedValue();
    vi.spyOn(registrationReadiness, "assertMobileRegistrationReady").mockResolvedValue();
    const admission = { _id: "admission", userId: "aaaaaaaaaaaaaaaaaaaaaaaa", studentId: "bbbbbbbbbbbbbbbbbbbbbbbb", totalMinor: total, terms, paidMinor: 100000 };
    const db = { listCollections: () => ({ toArray: async () => [{ name: "admissions", type: "collection", options: { validator: ADMISSION_VALIDATORS.admissions } }] }),
      collection: (name: string) => ({
        listIndexes: () => ({ toArray: async () => [] }), countDocuments: async () => 0, aggregate: () => ({ hasNext: async () => false }),
        find: () => name === "admissions" ? [admission] : [],
        findOne: async () => name === "users" ? (defect === "identity" ? null : { role: "STUDENT" }) : { courseSnapshot: { amountMinor: total, financialTerms: terms }, payment: { status: StudentPaymentStatus.PARTIALLY_PAID } },
      }),
    } as unknown as mongo.Db;
    expect(await inspectAdmissionPersistence(db)).toMatchObject({ ready: false, blockers: ["INCONSISTENT_ADMISSION_FINANCES"] });
  });

  it("rejects incompatible collection validation before attempting index creation", async () => {
    vi.spyOn(courseReadiness, "assertCoursePersistenceReady").mockResolvedValue();
    vi.spyOn(registrationReadiness, "assertMobileRegistrationReady").mockResolvedValue();
    const db = { listCollections: () => ({ toArray: async () => [{ name: "admissions", type: "collection", options: {} }] }),
      collection: () => ({ aggregate: () => ({ hasNext: async () => false }) }),
    } as unknown as mongo.Db;
    expect(await inspectAdmissionPersistence(db)).toMatchObject({ ready: false, blockers: ["INCOMPATIBLE_COLLECTION:admissions"] });
  });

  it("blocks cross-collection operation collisions and unreferenced attached receipts", async () => {
    const payment = { _id: "payment", admissionId: "admission", studentId: "student", userId: "user", original: { receiptId: "original" } };
    const correction = { paymentId: "payment", admissionId: "admission", operationId: "operation" };
    const receipt = { _id: "unreferenced", admissionId: "admission", studentId: "student", userId: "user", attachedTo: "payment" };
    const db = { collection: (name: string) => ({
      find: () => name === "payment_corrections" ? [correction] : name === "payment_receipt_assets" ? [receipt] : [],
      findOne: async () => name === "payments" ? payment : name === "admissions" ? { _id: "admission" } : null,
    }) } as unknown as mongo.Db;
    expect(await inspectAdmissionRelationships(db, new Set(["payment_corrections", "payment_receipt_assets"]))).toEqual(expect.arrayContaining(["CONFLICTING_FINANCIAL_OPERATION", "UNREFERENCED_ATTACHED_RECEIPT"]));
  });

  it("rejects incompatible admission flag combinations and permits a disabled feature", () => {
    const config = { ADMISSION_PAYMENTS_ENABLED: true, COURSE_PACKAGES_ENABLED: true, STUDENT_SELF_REGISTRATION_ENABLED: false, NODE_ENV: "test" as const };
    expect(() => assertAdmissionFeatureConfiguration({ ...config, COURSE_PACKAGES_ENABLED: false })).toThrow();
    expect(() => assertAdmissionFeatureConfiguration({ ...config, STUDENT_SELF_REGISTRATION_ENABLED: true })).toThrow();
    expect(() => assertAdmissionFeatureConfiguration({ ...config, NODE_ENV: "production" })).toThrow();
    expect(() => assertAdmissionFeatureConfiguration({ ...config, NODE_ENV: "production", ADMISSION_PAYMENTS_ENABLED: false })).not.toThrow();
  });

  it("does not initialize admission providers while the admission feature is disabled", () => {
    const container = diContainer.createChildContainer();
    registerDependencies(container, { NODE_ENV: "test", SMS_PROVIDER: "disabled", RECEIPT_STORAGE_PROVIDER: "disabled" });
    expect(container.isRegistered(DI_TOKENS.ADMISSIONS.SERVICE, false)).toBe(false);
    expect(container.isRegistered(DI_TOKENS.ADMISSIONS.PAYMENTS, false)).toBe(false);
  });

  it("rejects production admission wiring and invalid private storage without initializing providers", () => {
    const container = diContainer.createChildContainer();
    expect(() => registerAdmissionDependencies(container, { NODE_ENV: "production", RECEIPT_STORAGE_PROVIDER: "fake" })).toThrow();
    expect(() => parsePrivateCloudinaryConfig({})).toThrow();
    expect(() => registerAdmissionDependencies(container, { NODE_ENV: "test", RECEIPT_STORAGE_PROVIDER: "cloudinary" })).toThrow();
  });

  it("resumes authorized migration after interrupted index creation and verifies idempotently", async () => {
    vi.spyOn(courseReadiness, "assertCoursePersistenceReady").mockResolvedValue();
    vi.spyOn(registrationReadiness, "assertMobileRegistrationReady").mockResolvedValue();
    const catalog = new Map<string, mongo.Document>();
    const indexes = new Map<string, mongo.IndexDescriptionInfo[]>();
    const createCollection = vi.fn(async (name: string, options: mongo.Document) => {
      catalog.set(name, options);
      indexes.set(name, []);
    });
    let interrupt = true;
    const createIndex = vi.fn(async (name: string, key: mongo.IndexDescriptionInfo["key"], options: mongo.CreateIndexesOptions) => {
      if (interrupt) { interrupt = false; throw new Error("Synthetic interruption"); }
      indexes.get(name)!.push({ key, name: options.name!, ...(options.unique ? { unique: true } : {}) });
    });
    const db = { databaseName: "driveflow_test", command: async () => ({ setName: "rs0", isWritablePrimary: true, maxWireVersion: 21, logicalSessionTimeoutMinutes: 30 }),
      listCollections: () => ({ toArray: async () => [...catalog].map(([name, options]) => ({ name, type: "collection", options })) }),
      createCollection,
      collection: (name: string) => ({ listIndexes: () => ({ toArray: async () => indexes.get(name) ?? [] }),
        countDocuments: async () => 0, aggregate: () => ({ hasNext: async () => false }), find: () => [],
        createIndex: (key: mongo.IndexDescriptionInfo["key"], options: mongo.CreateIndexesOptions) => createIndex(name, key, options) }),
    } as unknown as mongo.Db;
    const directory = await mkdtemp(join(tmpdir(), "admission-migration-test-"));
    try {
      const file = join(directory, "synthetic-backup");
      const backup = "Synthetic backup evidence";
      await writeFile(file, backup);
      const options = parseAdmissionMigrationArguments(["--mode", "apply", "--database", "driveflow_test", "--confirm-database", "driveflow_test", "--replica-set", "rs0", "--maintenance-authorized", "yes", "--restore-verified", "yes", "--backup-file", file, "--backup-sha256", createHash("sha256").update(backup).digest("hex")]);
      await expect(runAdmissionsMigration(db, options)).rejects.toMatchObject({ diagnostic: { stage: "create-index" } });
      expect(createCollection).toHaveBeenCalledTimes(5);
      expect(await runAdmissionsMigration(db, options)).toMatchObject({ ready: true, blockers: [] });
      const writes = createIndex.mock.calls.length;
      expect(await runAdmissionsMigration(db, options)).toMatchObject({ ready: true });
      expect(createIndex).toHaveBeenCalledTimes(writes);
      expect(createCollection).toHaveBeenCalledTimes(5);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it("plans approved new indexes and rejects incompatible uniqueness", () => {
    expect(planAdmissionIndexes(new Map()).missing).toEqual(ADMISSION_INDEXES);
    const incompatible = planAdmissionIndexes(new Map([["admissions", [{ name: "uq_admissions_student", key: { studentId: 1 }, unique: false }]]]));
    expect(incompatible.incompatible).toContain("uq_admissions_student");
  });
});
