import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import type { mongo } from "mongoose";

import { OTP_CONFIG } from "../../../config/otp.config.js";
import { OtpStatus } from "../../../shared/constants/enums/index.js";
import type { IStudentsMigrationArguments } from "./students-migration-arguments.js";
import { backfillStudentsData, parseSessionReview, type ReviewedSession } from "./students-migration-backfill.js";
import { inspectStudentsIndexes } from "./students-migration-indexes.js";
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
  const reviewed = options.mode === "apply" ? await verifyApplyPrerequisites(options) : [];
  const preflight = await inspectStudentsMigration(db, options.database, options.replicaSet);
  if (options.mode !== "apply" || preflight.blockers.length > 0) {
    return { mode: options.mode, ...preflight, applied: false };
  }

  const plan = preflight.migrationPlan;
  for (const name of plan.collectionsToCreate) {
    await db.createCollection(name);
  }
  for (const { collection, key, name, unique, expireAfterSeconds, partialFilterExpression } of plan.indexesToCreate) {
    await db.collection(collection).createIndex(key, {
      name, unique, expireAfterSeconds, partialFilterExpression, commitQuorum: "votingMembers",
    });
  }

  const collections = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map(({ name }) => name));
  const installed = await inspectStudentsIndexes(db, collections);
  if (!installed.indexPlan.every(({ present, incompatible }) => present && !incompatible)) {
    throw new Error("Index verification failed before index retirement or data backfill.");
  }

  // Without proven v2 provenance, redeemable challenges created under the old uniqueness rule must be reissued.
  const now = new Date();
  const otp = await db.collection("otp_challenges").updateMany(incompatibleLiveOtpFilter(installed.legacyOtpIndexes > 0), {
    $set: {
      status: OtpStatus.INVALIDATED, otpHash: null, proofExpiresAt: null,
      updatedAt: now, purgeAt: new Date(now.getTime() + OTP_CONFIG.METADATA_RETENTION_MS),
    },
  });
  for (const { collection, name } of installed.retirement) {
    await db.collection(collection).dropIndex(name);
  }
  const data = await backfillStudentsData(db, reviewed);
  const verification = await inspectStudentsMigration(db, options.database, options.replicaSet);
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
