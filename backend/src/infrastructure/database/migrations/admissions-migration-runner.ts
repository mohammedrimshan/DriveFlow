import type { mongo } from "mongoose";
import { ADMISSION_VALIDATORS, inspectAdmissionPersistence } from "./admissions-migration-indexes.js";
import { parseStudentsMigrationArguments, type IStudentsMigrationArguments } from "./students-migration-arguments.js";
import { runMigrationStage } from "./students-migration-diagnostics.js";
import { verifyApplyPrerequisites } from "./students-migration-runner.js";

export type AdmissionMigrationArguments = IStudentsMigrationArguments & { maintenanceAuthorized?: true; restoreVerified?: true };

export function parseAdmissionMigrationArguments(args: readonly string[]): AdmissionMigrationArguments {
  const parsed = parseStudentsMigrationArguments(args);
  if (parsed.apply?.sessionReviewFile) throw new Error("Session review is outside admission migration scope");
  return parsed.mode === "apply" ? { ...parsed, maintenanceAuthorized: true, restoreVerified: true } : parsed;
}

export async function runAdmissionsMigration(db: mongo.Db, options: AdmissionMigrationArguments) {
  if (options.mode === "apply" && (!options.maintenanceAuthorized || !options.restoreVerified)) throw new Error("Apply requires explicit authorization and verified restoration");
  parseStudentsMigrationArguments(["--mode", "dry-run", "--database", options.database, "--confirm-database", options.database, "--replica-set", options.replicaSet]);
  if (db.databaseName !== options.database || !["dry-run", "apply", "verify"].includes(options.mode) || options.apply?.sessionReviewFile) throw new Error("Invalid admission migration target");
  const hello = await db.command({ hello: 1 });
  if (hello.setName !== options.replicaSet || hello.isWritablePrimary !== true || hello.msg === "isdbgrid" ||
      !(hello.maxWireVersion >= 17) || !(hello.logicalSessionTimeoutMinutes > 0)) throw new Error("Unsupported database topology");
  if (options.mode === "apply") await runMigrationStage({ stage: "check-apply-prerequisites" }, () => verifyApplyPrerequisites(options));
  const plan = await runMigrationStage({ stage: "read-preflight" }, () => inspectAdmissionPersistence(db));
  if (options.mode !== "apply" || plan.blockers.length) return plan;
  for (const name of plan.missingCollections) await runMigrationStage({ stage: "create-collection", collection: name }, () => db.createCollection(name, { validator: ADMISSION_VALIDATORS[name], validationLevel: "strict", validationAction: "error" }));
  for (const index of plan.missingIndexes) await runMigrationStage({ stage: "create-index", collection: index.collection, index: index.name }, () => db.collection(index.collection).createIndex(index.key, { name: index.name,
    ...(index.unique ? { unique: true } : {}), commitQuorum: "votingMembers" }));
  return runMigrationStage({ stage: "verify-migration" }, () => inspectAdmissionPersistence(db));
}
