import { mongo } from "mongoose";

import {
  assertStudentsMigrationUri,
  parseStudentsMigrationArguments,
  STUDENTS_MIGRATION_USAGE,
} from "../src/infrastructure/database/migrations/students-migration-arguments.js";
import { runStudentsMigration } from "../src/infrastructure/database/migrations/students-migration-runner.js";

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
    console.log(JSON.stringify(report, null, 2));
    if (report.blockers.length > 0 ||
      (options.mode !== "dry-run" && !report.dataAndIndexChecksPassed)) {
      process.exitCode = 1;
    }
  } catch {
    // Driver errors can include hosts, credentials or identifier values.
    console.error("Migration stopped. Check target confirmation, replica-set compatibility, permissions and apply prerequisites. Re-run dry-run before resuming after an interrupted apply.");
    process.exitCode = 1;
  } finally {
    if (client !== undefined) {
      try {
        await client.close();
      } catch {
        console.error("Unable to close the migration client cleanly.");
        process.exitCode = 1;
      }
    }
  }
}

void main();
