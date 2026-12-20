import { mongo } from "mongoose";
import { parseStudentsV2Arguments, runStudentsV2Migration } from "../src/infrastructure/database/migrations/students-v2-migration.js";
import { assertStudentsMigrationUri, STUDENTS_MIGRATION_USAGE } from "../src/infrastructure/database/migrations/students-migration-arguments.js";

async function main() {
  let client: mongo.MongoClient | undefined;
  try {
    const options = parseStudentsV2Arguments(process.argv.slice(2));
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error("Missing database URI");
    assertStudentsMigrationUri(uri, options.database);
    client = new mongo.MongoClient(uri, { replicaSet: options.replicaSet, readPreference: "primary",
      readConcern: { level: "majority" }, writeConcern: { w: "majority" }, serverSelectionTimeoutMS: 5000 });
    const result = await runStudentsV2Migration(client.db(), options);
    console.log(JSON.stringify(result, null, 2));
    if (result.blockers.length || (options.mode !== "dry-run" && !result.ready)) process.exitCode = 1;
  } catch {
    console.error("students-v2 migration rejected or failed. " + STUDENTS_MIGRATION_USAGE);
    process.exitCode = 1;
  } finally {
    try { await client?.close(); } catch { console.error("students-v2 database cleanup failed"); process.exitCode = 1; }
  }
}
void main();
