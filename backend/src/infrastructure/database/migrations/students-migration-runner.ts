import { rejectRevisedAdmissionsForLegacyApply } from "./admissions-compatibility.js";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import type { mongo } from "mongoose";

import { OTP_CONFIG } from "../../../config/otp.config.js";
import { OtpStatus } from "../../../shared/constants/enums/index.js";
import type { IStudentsMigrationArguments } from "./students-migration-arguments.js";
import { backfillStudentsData, parseSessionReview, type ReviewedSession } from "./students-migration-backfill.js";
import { runMigrationStage, StudentsMigrationFailure } from "./students-migration-diagnostics.js";
import { inspectStudentsIndexes, studentsIndexOptions } from "./students-migration-indexes.js";
import { incompatibleLiveOtpFilter, inspectStudentsMigration } from "./students-migration-preflight.js";

export async function verifyApplyPrerequisites(options: IStudentsMigrationArguments): Promise<ReviewedSession[]> {
  const apply = options.apply;
  if (options.mode !== "apply" || !apply) throw new Error("Apply requires explicit authorization.");

  const backup = await stat(apply.backupFile);
  if (!backup.isFile() || backup.size === 0) throw new Error("A nonempty backup archive is required.");
  const hash = createHash("sha256");
  for await (const bytes of createReadStream(apply.backupFile)) hash.update(bytes);
  if (hash.digest("hex") !== apply.backupSha256) throw new Error("The backup checksum does not match.");

  if (!apply.sessionReviewFile) return [];
  const input: unknown = JSON.parse(await readFile(apply.sessionReviewFile, "utf8"));
  return parseSessionReview(input, options.database, options.replicaSet);
}

export async function runStudentsMigration(db: mongo.Db, options: IStudentsMigrationArguments) {
  const reviewed = options.mode === "apply"
    ? await runMigrationStage({ stage: "check-apply-prerequisites" }, () => verifyApplyPrerequisites(options))
    : [];
  const preflight = await runMigrationStage({ stage: options.mode === "verify" ? "verify-migration" : "read-preflight" },
    () => inspectStudentsMigration(db, options.database, options.replicaSet));
  if (options.mode !== "apply" || preflight.blockers.length > 0) {
    return { mode: options.mode, ...preflight, applied: false };
  }

  await rejectRevisedAdmissionsForLegacyApply(db);
  const plan = preflight.migrationPlan;
  for (const name of plan.collectionsToCreate) {
    await runMigrationStage({ stage: "create-collection", collection: name }, () => db.createCollection(name));
  }
  for (const index of plan.indexesToCreate) {
    await runMigrationStage({ stage: "create-index", collection: index.collection, index: index.name },
      () => db.collection(index.collection).createIndex(index.key, studentsIndexOptions(index)));
  }

  const installed = await runMigrationStage({ stage: "verify-indexes" }, async () => {
    const collections = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map(({ name }) => name));
    return inspectStudentsIndexes(db, collections);
  });
  const invalidIndex = installed.indexPlan.find(({ present, incompatible }) => !present || incompatible);
  if (invalidIndex) {
    throw new StudentsMigrationFailure({
      stage: "verify-indexes", collection: invalidIndex.collection, index: invalidIndex.index,
    });
  }

  // Without proven v2 provenance, redeemable challenges created under the old uniqueness rule must be reissued.
  const now = new Date();
  const otp = await runMigrationStage({ stage: "invalidate-legacy-otp", collection: "otp_challenges" },
    () => db.collection("otp_challenges").updateMany({ $and: [incompatibleLiveOtpFilter(installed.legacyOtpIndexes > 0), { policyVersion: { $exists: false }, bindingVersion: { $exists: false } }] }, {
      $set: {
        status: OtpStatus.INVALIDATED, otpHash: null, proofExpiresAt: null,
        updatedAt: now, purgeAt: new Date(now.getTime() + OTP_CONFIG.METADATA_RETENTION_MS),
      },
    }));
  for (const { collection, name } of installed.retirement) {
    await runMigrationStage({ stage: "retire-index", collection, ...(collection === "users" && { index: "email_1" }) },
      () => db.collection(collection).dropIndex(name));
  }
  const data = await runMigrationStage({ stage: "backfill-data" }, () => backfillStudentsData(db, reviewed));
  const verification = await runMigrationStage({ stage: "verify-migration" },
    () => inspectStudentsMigration(db, options.database, options.replicaSet));
  return {
    mode: options.mode, ...verification,
    applied: true,
    changes: {
      ...data,
      reviewedSessions: reviewed.length,
      legacyOtpChallengesInvalidated: otp.modifiedCount,
      collectionsCreated: plan.collectionsToCreate,
      indexesCreated: plan.indexesToCreate.map(({ name }) => name),
      indexesRetired: installed.retirement,
    },
  };
}
