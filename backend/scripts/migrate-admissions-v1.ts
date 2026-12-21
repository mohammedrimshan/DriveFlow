import { mongo } from "mongoose";
import { StudentsMigrationFailure } from "../src/infrastructure/database/migrations/students-migration-diagnostics.js";
import { assertStudentsMigrationUri } from "../src/infrastructure/database/migrations/students-migration-arguments.js";
import { runAdmissionsMigration, parseAdmissionMigrationArguments } from "../src/infrastructure/database/migrations/admissions-migration-runner.js";
async function main() {
  let client: mongo.MongoClient | undefined;
  try {
    const options = parseAdmissionMigrationArguments(process.argv.slice(2));
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error("Invalid database target");
    assertStudentsMigrationUri(uri, options.database);
    client = new mongo.MongoClient(uri, { replicaSet: options.replicaSet, readPreference: "primary", readConcern: { level: "majority" }, writeConcern: { w: "majority" }, serverSelectionTimeoutMS: 5000 });
    const result = await runAdmissionsMigration(client.db(), options);
    console.log(JSON.stringify(result, null, 2));
    if (result.blockers.length || (options.mode !== "dry-run" && !result.ready)) process.exitCode = 1;
  } catch (error) {
    console.error("admissions-v1 migration rejected or failed.", error instanceof StudentsMigrationFailure ? JSON.stringify(error.diagnostic) : "");
    process.exitCode = 1;
  } finally {
    try { await client?.close(); } catch { process.exitCode = 1; }
  }
}
void main();
