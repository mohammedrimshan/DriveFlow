import { rejectRevisedAdmissionsForLegacyApply } from "./admissions-compatibility.js";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { mongo } from "mongoose";
import { parseStudentsMigrationArguments, assertStudentsMigrationUri, type StudentsMigrationMode } from "./students-migration-arguments.js";
import { COURSE_COLLECTION, inspectCoursePersistence } from "./courses-migration-indexes.js";

export const COURSES_MIGRATION_USAGE = "Use --mode dry-run|apply|verify --database <name> --confirm-database <name> --replica-set <name>. Apply also requires --maintenance-authorized yes --restore-verified yes --backup-file <path> --backup-sha256 <64-hex>.";

interface CoursesMigrationArguments {
  mode: StudentsMigrationMode;
  database: string;
  replicaSet: string;
  apply?: { maintenanceAuthorized: true; restoreVerified: true; backupFile: string; backupSha256: string };
}

export function parseCoursesMigrationArguments(args: readonly string[]): CoursesMigrationArguments {
  if (args.includes("--session-review-file")) throw new Error(COURSES_MIGRATION_USAGE);
  try {
    const { mode, database, replicaSet, apply } = parseStudentsMigrationArguments(args);
    return { mode, database, replicaSet, ...(apply ? { apply: { maintenanceAuthorized: true, restoreVerified: true,
      backupFile: apply.backupFile, backupSha256: apply.backupSha256 } } : {}) };
  }
  catch { throw new Error(COURSES_MIGRATION_USAGE); }
}

export function assertCoursesMigrationUri(uri: string, database: string): void {
  assertStudentsMigrationUri(uri, database);
}

async function verifyBackup(options: CoursesMigrationArguments): Promise<void> {
  const apply = options.apply;
  if (!apply || apply.maintenanceAuthorized !== true || apply.restoreVerified !== true || !/^[a-f0-9]{64}$/.test(apply.backupSha256)) throw new Error("Apply authorization is required");
  const backup = await stat(apply.backupFile);
  if (!backup.isFile() || backup.size === 0) throw new Error("A nonempty verified backup is required");
  const hash = createHash("sha256");
  for await (const bytes of createReadStream(apply.backupFile)) hash.update(bytes);
  if (hash.digest("hex") !== apply.backupSha256) throw new Error("Backup checksum mismatch");
}

export function courseMigrationDiagnostic(stage: string, error: unknown) {
  const code = typeof error === "object" && error !== null && "code" in error && typeof error.code === "number" ? error.code : undefined;
  return { migration: "courses-v1", stage, ...(code === undefined ? {} : { code }) };
}

async function preflight(db: mongo.Db, options: CoursesMigrationArguments) {
  if (db.databaseName !== options.database) throw new Error("Database target mismatch");
  const hello = await db.command({ hello: 1 });
  if (hello.setName !== options.replicaSet || hello.isWritablePrimary !== true || hello.msg === "isdbgrid" ||
    !(hello.logicalSessionTimeoutMinutes > 0) || !(hello.maxWireVersion >= 17)) throw new Error("Unsupported database topology");
  const plan = await inspectCoursePersistence(db);
  const blockers = [...plan.incompatible];
  if (plan.incompatibleCollection) blockers.push("INCOMPATIBLE_COLLECTION");
  if (plan.exists && !plan.incompatibleCollection) {
    const collection = db.collection(COURSE_COLLECTION);
    const invalid = await collection.aggregate([
      { $match: { $expr: { $not: [{ $cond: [
        { $eq: [{ $type: "$code" }, "string"] },
        { $regexMatch: { input: "$code", regex: "^[A-Z0-9_-]{1,50}\\z" } }, false,
      ] }] } } }, { $limit: 1 },
    ]).hasNext();
    const duplicate = await collection.aggregate([
      { $group: { _id: "$code", count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }, { $limit: 1 },
    ]).hasNext();
    if (invalid) blockers.push("INVALID_CANONICAL_CODE");
    if (duplicate) blockers.push("DUPLICATE_CANONICAL_CODE");
  }
  return { plan, blockers, ready: plan.exists && !plan.incompatibleCollection && plan.missing.length === 0 && blockers.length === 0 };
}

export async function runCoursesMigration(db: mongo.Db, options: CoursesMigrationArguments) {
  if (options.mode !== "dry-run" && options.mode !== "apply" && options.mode !== "verify") throw new Error("Invalid migration mode");
  let stage = "check-target";
  try {
    // Revalidate the confirmed target even for callers outside the CLI.
    parseCoursesMigrationArguments(["--mode", "dry-run", "--database", options.database,
      "--confirm-database", options.database, "--replica-set", options.replicaSet]);
    if (db.databaseName !== options.database) throw new Error("Database target mismatch");
    if (options.mode === "apply") {
      stage = "check-backup";
      await verifyBackup(options);
    }
    stage = "preflight";
    const before = await preflight(db, options);
    const changes: { collectionCreated: boolean; indexesCreated: string[] } = { collectionCreated: false, indexesCreated: [] };
    if (options.mode !== "apply" || before.blockers.length) {
      return { mode: options.mode, ...before, changes };
    }
    await rejectRevisedAdmissionsForLegacyApply(db);
    if (!before.plan.exists) {
      stage = "create-collection";
      await db.createCollection(COURSE_COLLECTION);
      changes.collectionCreated = true;
    }
    for (const index of before.plan.missing) {
      stage = "create-index:" + index.name;
      await db.collection(COURSE_COLLECTION).createIndex(index.key, {
        name: index.name, ...(index.unique ? { unique: true } : {}), commitQuorum: "votingMembers",
      });
      changes.indexesCreated.push(index.name);
    }
    stage = "verify";
    return { mode: options.mode, ...await preflight(db, options), changes };
  } catch (error) {
    throw new CoursesMigrationFailure(courseMigrationDiagnostic(stage, error));
  }
}

export class CoursesMigrationFailure extends Error {
  constructor(readonly diagnostic: ReturnType<typeof courseMigrationDiagnostic>) {
    super("Course migration failed");
  }
}
