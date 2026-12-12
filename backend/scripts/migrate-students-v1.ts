import { mongo } from "mongoose";

import {
  assertStudentsMigrationUri,
  parseStudentsMigrationArguments,
  STUDENTS_MIGRATION_USAGE,
} from "../src/infrastructure/database/migrations/students-migration-arguments.js";
import { runStudentsMigration } from "../src/infrastructure/database/migrations/students-migration-runner.js";
import { StudentsMigrationFailure } from "../src/infrastructure/database/migrations/students-migration-diagnostics.js";

async function main(): Promise<void> {
  let options: ReturnType<typeof parseStudentsMigrationArguments>;
  try {
    options = parseStudentsMigrationArguments(process.argv.slice(2));
  } catch {
    console.error(STUDENTS_MIGRATION_USAGE);
    process.exitCode = 1;
    return;
  }

  const uri = process.env.MONGODB_URI;
  if (uri === undefined || uri.length === 0) {
    console.error("Supply MONGODB_URI through the process environment.");
    process.exitCode = 1;
    return;
  }

  let client: mongo.MongoClient | undefined;
  try {
    assertStudentsMigrationUri(uri, options.database);
    client = new mongo.MongoClient(uri, {
      replicaSet: options.replicaSet,
      readPreference: "primary",
      readConcern: { level: "majority" },
      writeConcern: { w: "majority" },
      serverSelectionTimeoutMS: 5000,
    });
    const db = client.db();
    if (db.databaseName !== options.database) {
      console.error("The URI database does not match the confirmed database.");
      process.exitCode = 1;
      return;
    }

    const report = await runStudentsMigration(db, options);
    // Keep record references and catalog-supplied legacy index names out of terminal logs.
    const { count } = report.manualReconciliation;
    const safeRetirement = ({ collection }: { collection: string }) =>
      collection === "users" ? { collection, name: "email_1" } : { collection };
    console.log(JSON.stringify({
      ...report,
      manualReconciliation: { count },
      migrationPlan: {
        ...report.migrationPlan, indexesToRetire: report.migrationPlan.indexesToRetire.map(safeRetirement),
      },
      ...("changes" in report && report.changes ? {
        changes: { ...report.changes, indexesRetired: report.changes.indexesRetired.map(safeRetirement) },
      } : {}),
    }, null, 2));
    if (report.blockers.length > 0 ||
      (options.mode !== "dry-run" && !report.dataAndIndexChecksPassed)) {
      process.exitCode = 1;
    }
  } catch (error) {
    const failure = error instanceof StudentsMigrationFailure
      ? error
      : new StudentsMigrationFailure({ stage: "confirm-target" }, error);
    console.error(JSON.stringify({ migration: "students-v1", mode: options.mode, ...failure.diagnostic }));
    process.exitCode = 1;
  } finally {
    if (client !== undefined) {
      try {
        await client.close();
      } catch (error) {
        const failure = new StudentsMigrationFailure({ stage: "close-client" }, error);
        console.error(JSON.stringify({ migration: "students-v1", mode: options.mode, ...failure.diagnostic }));
        process.exitCode = 1;
      }
    }
  }
}

void main();
