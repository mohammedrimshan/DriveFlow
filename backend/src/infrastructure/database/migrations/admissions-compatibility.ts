import type { mongo } from "mongoose";
/** Old apply tools must not run against a database that has begun the later financial rollout. */
export async function rejectRevisedAdmissionsForLegacyApply(db: mongo.Db) {
  const catalog = await db.listCollections({}, { nameOnly: true }).toArray();
  const revised = new Set(["admissions", "payments", "payment_corrections", "payment_receipt_assets", "notification_outbox"]);
  for (const item of catalog) {
    if (item.name === "course_packages" && await db.collection(item.name).countDocuments({ financialTerms: { $exists: true } }, { limit: 1 })) throw new Error("Revised Course terms require admission migration tooling.");
    if (item.name === "student_profiles" && await db.collection(item.name).countDocuments({ "courseSnapshot.financialTerms": { $exists: true } }, { limit: 1 })) throw new Error("Revised Student snapshots require admission migration tooling.");
    if (revised.has(item.name) && await db.collection(item.name).countDocuments({}, { limit: 1 })) throw new Error("Revised admission persistence requires its own migration tooling.");
  }
}
