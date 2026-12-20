import { mongo } from "mongoose";
import { assertCoursesMigrationUri, courseMigrationDiagnostic, CoursesMigrationFailure, COURSES_MIGRATION_USAGE,
  parseCoursesMigrationArguments, runCoursesMigration } from "../src/infrastructure/database/migrations/courses-migration-runner.js";

async function main() {
  let options: ReturnType<typeof parseCoursesMigrationArguments>;
  try { options = parseCoursesMigrationArguments(process.argv.slice(2)); }
  catch { console.error(COURSES_MIGRATION_USAGE); process.exitCode = 1; return; }
  let client: mongo.MongoClient | undefined;
  try {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error("MONGODB_URI is required");
    assertCoursesMigrationUri(uri, options.database);
    client = new mongo.MongoClient(uri, { replicaSet: options.replicaSet, readPreference: "primary",
      readConcern: { level: "majority" }, writeConcern: { w: "majority" }, serverSelectionTimeoutMS: 5000 });
    const report = await runCoursesMigration(client.db(), options);
    console.log(JSON.stringify(report, null, 2));
    if (report.blockers.length || (options.mode !== "dry-run" && !report.ready)) process.exitCode = 1;
  } catch (error) {
    console.error(JSON.stringify(error instanceof CoursesMigrationFailure ? error.diagnostic : courseMigrationDiagnostic("confirm-target", error)));
    process.exitCode = 1;
  } finally {
    try { await client?.close(); }
    catch (error) { console.error(JSON.stringify(courseMigrationDiagnostic("close-client", error))); process.exitCode = 1; }
  }
}
void main();
