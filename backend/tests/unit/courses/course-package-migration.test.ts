import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { mongo } from "mongoose";
import { describe, expect, it, vi } from "vitest";
import { coursePackagesEnabledSchema } from "../../../src/config/env.config.js";
import { CoursePackageModel } from "../../../src/modules/courses/infrastructure/models/course-package.model.js";
import { assertCoursePersistenceReady, COURSE_COLLECTION, COURSE_INDEXES, planCourseIndexes } from "../../../src/infrastructure/database/migrations/courses-migration-indexes.js";
import { assertCoursesMigrationUri, courseMigrationDiagnostic, parseCoursesMigrationArguments, runCoursesMigration } from "../../../src/infrastructure/database/migrations/courses-migration-runner.js";

const target = ["--database", "driveflow_test", "--confirm-database", "driveflow_test", "--replica-set", "rs0"];
const options = parseCoursesMigrationArguments(["--mode", "dry-run", ...target]);
function installedIndexes(): mongo.IndexDescriptionInfo[] {
  return COURSE_INDEXES.map((index) => ({ v: 2, ...index }));
}

function database(initiallyExists = false, initialIndexes: mongo.IndexDescriptionInfo[] = [], revisedFinancial = false) {
  let exists = initiallyExists;
  const indexes = [...initialIndexes];
  const createIndex = vi.fn(async (key: Record<string, 1>, options: { name: string; unique?: boolean }) => {
    indexes.push({ v: 2, key, name: options.name, ...(options.unique ? { unique: true } : {}) }); return options.name;
  });
  const createCollection = vi.fn(async () => { exists = true; });
  const listCollections = vi.fn(() => ({ toArray: async () => exists ? [{ name: COURSE_COLLECTION, type: "collection", options: {} }] : [] }));
  const collection = vi.fn(() => ({ listIndexes: () => ({ toArray: async () => indexes }),
    aggregate: () => ({ hasNext: async () => false }), countDocuments: async () => revisedFinancial ? 1 : 0, createIndex }));
  const command = vi.fn(async () => ({ setName: "rs0", isWritablePrimary: true, logicalSessionTimeoutMinutes: 30, maxWireVersion: 21 }));
  const db = { databaseName: "driveflow_test", listCollections, collection, createCollection, command } as unknown as mongo.Db;
  return { db, createIndex, createCollection, listCollections, collection, command };
}

describe("Course flag and migration safeguards", () => {
  it("defaults to disabled and requires exact boolean strings", () => {
    expect(coursePackagesEnabledSchema.parse(undefined)).toBe(false);
    expect(coursePackagesEnabledSchema.parse("true")).toBe(true);
    expect(coursePackagesEnabledSchema.parse("false")).toBe(false);
    for (const value of ["TRUE", "1", "yes", "", true]) expect(coursePackagesEnabledSchema.safeParse(value).success).toBe(false);
  });
  it("skips all persistence checks when disabled", async () => {
    const f = database();
    await assertCoursePersistenceReady(false, f.db);
    expect(f.listCollections).not.toHaveBeenCalled();
  });
  it("rejects missing collection and indexes when enabled", async () => {
    const f = database();
    await expect(assertCoursePersistenceReady(true, f.db)).rejects.toThrow();
    expect(f.createCollection).not.toHaveBeenCalled();
    expect(f.createIndex).not.toHaveBeenCalled();
  });
  it("accepts the exact provisioned index set and disables automatic provisioning", async () => {
    const f = database(true, installedIndexes());
    await assertCoursePersistenceReady(true, f.db);
    expect(CoursePackageModel.schema.options.autoCreate).toBe(false);
    expect(CoursePackageModel.schema.options.autoIndex).toBe(false);
    for (const index of COURSE_INDEXES) {
      expect(CoursePackageModel.schema.indexes()).toContainEqual([index.key, expect.objectContaining({ name: index.name, ...(index.unique ? { unique: true } : {}) })]);
    }
  });
  it.each([{ unique: false }, { sparse: true }, { hidden: true }, { partialFilterExpression: { code: "X" } }, { collation: { locale: "en" } }])("reports incompatible unique index options", (change) => {
    const indexes = installedIndexes();
    indexes[0] = { ...indexes[0]!, ...change };
    expect(planCourseIndexes(indexes).incompatible).toContain("uq_course_packages_code");
  });
  it("detects incompatible key ordering and recognizes an idempotent plan", () => {
    expect(planCourseIndexes(installedIndexes())).toEqual({ missing: [], incompatible: [] });
    const indexes = installedIndexes();
    indexes[1] = { ...indexes[1]!, key: { _id: 1, name: 1 } };
    expect(planCourseIndexes(indexes).incompatible).toContain("idx_course_packages_name");
  });
  it("dry-run only inspects missing prerequisites", async () => {
    const f = database();
    expect(await runCoursesMigration(f.db, options)).toMatchObject({ ready: false, changes: { collectionCreated: false, indexesCreated: [] } });
    expect(f.createCollection).not.toHaveBeenCalled();
    expect(f.createIndex).not.toHaveBeenCalled();
  });
  it("read-only verify reports missing prerequisites", async () => {
    const f = database(true);
    expect(await runCoursesMigration(f.db, { ...options, mode: "verify" })).toMatchObject({ ready: false });
    expect(f.createIndex).not.toHaveBeenCalled();
  });
  it("rejects unauthorized apply and target mismatches", async () => {
    const f = database();
    expect(() => parseCoursesMigrationArguments(["--mode", "apply", ...target])).toThrow();
    await expect(runCoursesMigration(f.db, { ...options, mode: "apply" })).rejects.toThrow();
    await expect(runCoursesMigration(f.db, { ...options, database: "different" })).rejects.toThrow();
    expect(() => assertCoursesMigrationUri("mongodb://localhost/other", "driveflow_test")).toThrow();
    expect(() => parseCoursesMigrationArguments(["--mode", "dry-run", "--database", "admin", "--confirm-database", "admin", "--replica-set", "rs0"])).toThrow();
    expect(f.createCollection).not.toHaveBeenCalled();
  });
  it("reports sanitized errors and refuses incompatible topology", async () => {
    const f = database();
    f.command.mockResolvedValue({ setName: "wrong", isWritablePrimary: true, logicalSessionTimeoutMinutes: 30, maxWireVersion: 21 });
    await expect(runCoursesMigration(f.db, options)).rejects.toMatchObject({ diagnostic: { migration: "courses-v1", stage: "preflight" } });
    expect(courseMigrationDiagnostic("preflight", { code: 11000, message: "private", stack: "private" })).toEqual({ migration: "courses-v1", stage: "preflight", code: 11000 });
  });
  it("requires the verified backup checksum and provisions only missing items idempotently", async () => {
    const path = await mkdtemp(join(tmpdir(), "courses-migration-test-"));
    try {
      const file = join(path, "synthetic-backup");
      await writeFile(file, "synthetic");
      const hash = createHash("sha256").update("synthetic").digest("hex");
      const apply = parseCoursesMigrationArguments(["--mode", "apply", ...target, "--maintenance-authorized", "yes",
        "--restore-verified", "yes", "--backup-file", file, "--backup-sha256", hash]);
      const revised = database(true, installedIndexes(), true);
      await expect(runCoursesMigration(revised.db, apply)).rejects.toThrow();
      expect(revised.createIndex).not.toHaveBeenCalled();
      expect(revised.createCollection).not.toHaveBeenCalled();
      const f = database();
      await expect(runCoursesMigration(f.db, { ...apply, apply: { ...apply.apply!, backupSha256: "0".repeat(64) } })).rejects.toThrow();
      expect(f.createCollection).not.toHaveBeenCalled();
      expect(await runCoursesMigration(f.db, apply)).toMatchObject({ ready: true, changes: { collectionCreated: true, indexesCreated: COURSE_INDEXES.map((index) => index.name) } });
      expect(await runCoursesMigration(f.db, apply)).toMatchObject({ ready: true, changes: { collectionCreated: false, indexesCreated: [] } });
      expect(f.createCollection).toHaveBeenCalledTimes(1);
      expect(f.createIndex).toHaveBeenCalledTimes(3);
    } finally { await rm(path, { recursive: true, force: true }); }
  });
});
