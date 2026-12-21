import { rejectRevisedAdmissionsForLegacyApply } from "./admissions-compatibility.js";
import { isDeepStrictEqual } from "node:util";
import type { mongo } from "mongoose";
import { OtpPurpose, OtpStatus, OtpSubjectType, RegistrationDraftSessionScope, RegistrationDraftStatus, RegistrationSource } from "../../../shared/constants/enums/index.js";
import { MOBILE_REGISTRATION_POLICY_VERSION } from "../../../config/registration-draft.config.js";
import { REVISED_OTP_VERSIONS } from "../../../config/otp.config.js";
import { parseStudentsMigrationArguments, type IStudentsMigrationArguments } from "./students-migration-arguments.js";
import { verifyApplyPrerequisites } from "./students-migration-runner.js";
import { inspectStudentsIndexes, LIVE_OTP_STATUSES, STUDENTS_COLLECTIONS, studentsIndexOptions, type IPlannedIndex } from "./students-migration-indexes.js";

export const STUDENTS_V2_INDEXES: readonly IPlannedIndex[] = [
  { collection: "otp_challenges", name: "uq_otp_operation_binding_v2", key: { subjectType: 1, subjectId: 1, purpose: 1, channel: 1, bindingDigest: 1 },
    unique: true, partialFilterExpression: { policyVersion: REVISED_OTP_VERSIONS.POLICY } },
  { collection: "student_profiles", name: "uq_student_profiles_originating_draft", key: { originatingDraftId: 1 },
    unique: true, partialFilterExpression: { originatingDraftId: { $type: "objectId" } } },
];

const legacyDraft = { policyVersion: { $exists: false }, registrationSource: RegistrationSource.SELF,
  status: { $in: [RegistrationDraftStatus.IN_PROGRESS, RegistrationDraftStatus.AWAITING_STUDENT] } };
const legacySession = { scope: { $in: [RegistrationDraftSessionScope.SELF_REGISTRATION, RegistrationDraftSessionScope.CONTACT_VERIFIED_REGISTRATION] }, revokedAt: null };
const legacyOtp = { subjectType: OtpSubjectType.REGISTRATION_DRAFT, purpose: OtpPurpose.STUDENT_ACCOUNT_ACTIVATION,
  policyVersion: { $exists: false }, bindingVersion: { $exists: false }, status: { $in: LIVE_OTP_STATUSES } };

export function parseStudentsV2Arguments(args: readonly string[]): IStudentsMigrationArguments {
  if (args.includes("--session-review-file")) throw new Error("Session backfill is outside students-v2");
  return parseStudentsMigrationArguments(args);
}

export function planStudentsV2Indexes(indexes: ReadonlyMap<string, readonly mongo.IndexDescriptionInfo[]>) {
  const missing: IPlannedIndex[] = [];
  const incompatible: string[] = [];
  for (const expected of STUDENTS_V2_INDEXES) {
    const sameKey = (index: mongo.IndexDescriptionInfo) => isDeepStrictEqual(Object.entries(index.key), Object.entries(expected.key));
    const matches = (indexes.get(expected.collection) ?? []).filter((actual) => actual.name === expected.name || sameKey(actual));
    if (!matches.length) missing.push(expected);
    else if (matches.length !== 1 || !matches.every((actual) => actual.name === expected.name && sameKey(actual) && actual.unique === true &&
      !actual.hidden && !actual.sparse && !actual.collation && actual.expireAfterSeconds === undefined &&
      isDeepStrictEqual(actual.partialFilterExpression, expected.partialFilterExpression))) incompatible.push(expected.name!);
  }
  return { missing, incompatible };
}

async function inspect(db: mongo.Db, expectedReplicaSet?: string) {
  const hello = await db.command({ hello: 1 });
  if (!hello.setName || (expectedReplicaSet && hello.setName !== expectedReplicaSet) || hello.isWritablePrimary !== true ||
    hello.msg === "isdbgrid" || !(hello.logicalSessionTimeoutMinutes > 0) || !(hello.maxWireVersion >= 17)) throw new Error("Unsupported migration database topology");
  const { featureCompatibilityVersion: fcv } = await db.admin().command({ getParameter: 1, featureCompatibilityVersion: 1 });
  if (!fcv || typeof fcv.version !== "string" || !/^\d+\.\d+$/.test(fcv.version) || Number(fcv.version.split(".")[0]) < 6 ||
    fcv.targetVersion !== undefined || fcv.previousVersion !== undefined) throw new Error("Unsupported database feature compatibility version");
  const catalog = await db.listCollections({}, { nameOnly: false }).toArray();
  const collections = new Set(catalog.map(({ name }) => name));
  const required = ["users", "sessions", "master_data", "locations", ...STUDENTS_COLLECTIONS];
  if (!required.every((name) => collections.has(name)) || catalog.some((item) => required.includes(item.name) &&
    (item.type !== "collection" || !item.options || item.options.capped || item.options.timeseries || item.options.clusteredIndex ||
      (item.options.collation && item.options.collation.locale !== "simple")))) throw new Error("Existing Student persistence prerequisites are incompatible");
  const historical = await inspectStudentsIndexes(db, collections);
  if (historical.indexPlan.some((index) => !index.present || index.incompatible) || historical.retirement.length) throw new Error("Existing Student indexes require reconciliation");
  const indexes = new Map<string, mongo.IndexDescriptionInfo[]>();
  for (const { collection } of STUDENTS_V2_INDEXES) {
    if (!indexes.has(collection)) indexes.set(collection, await db.collection(collection).listIndexes().toArray());
  }
  const plan = planStudentsV2Indexes(indexes);
  const duplicateProfiles = await db.collection("student_profiles").aggregate([
    { $match: { originatingDraftId: { $type: "objectId" } } }, { $group: { _id: "$originatingDraftId", count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }, { $limit: 1 },
  ]).hasNext();
  const duplicateBindings = await db.collection("otp_challenges").aggregate([
    { $match: { policyVersion: REVISED_OTP_VERSIONS.POLICY } },
    { $group: { _id: { subjectType: "$subjectType", subjectId: "$subjectId", purpose: "$purpose", channel: "$channel", bindingDigest: "$bindingDigest" }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } }, { $limit: 1 },
  ]).hasNext();
  const invalidDraft = await db.collection("student_registration_drafts").countDocuments({ ...legacyDraft, $expr: { $or: [
    { $ne: [{ $type: "$expiresAt" }, "date"] }, { $ne: [{ $type: "$purgeAt" }, "date"] },
  ] } });
  const invalidOtpVersions = await db.collection("otp_challenges").countDocuments({ $expr: { $and: [
    { $or: [{ $ne: [{ $type: "$policyVersion" }, "missing"] }, { $ne: [{ $type: "$bindingVersion" }, "missing"] }] },
    { $or: [{ $ne: [{ $ifNull: ["$policyVersion", -1] }, REVISED_OTP_VERSIONS.POLICY] },
      { $ne: [{ $ifNull: ["$bindingVersion", -1] }, REVISED_OTP_VERSIONS.BINDING] }, { $ne: [{ $type: "$bindingDigest" }, "string"] }] },
  ] } });
  const invalidDraftVersions = await db.collection("student_registration_drafts").countDocuments({ $expr: { $and: [
    { $ne: [{ $type: "$policyVersion" }, "missing"] },
    { $ne: ["$policyVersion", MOBILE_REGISTRATION_POLICY_VERSION] },
  ] } });
  const blockers = [...plan.incompatible, ...(invalidOtpVersions || invalidDraftVersions ? ["INCOMPATIBLE_POLICY_VERSION"] : []), ...(duplicateProfiles ? ["DUPLICATE_ORIGIN"] : []), ...(duplicateBindings ? ["DUPLICATE_BINDING"] : []),
    ...(invalidDraft ? ["INVALID_LEGACY_EXPIRY"] : [])];
  const legacy = { drafts: await db.collection("student_registration_drafts").countDocuments(legacyDraft),
    sessions: await db.collection("registration_draft_sessions").countDocuments(legacySession),
    challenges: await db.collection("otp_challenges").countDocuments(legacyOtp) };
  return { plan, blockers, legacy, ready: !plan.missing.length && !blockers.length && !Object.values(legacy).some(Boolean) };
}

export async function assertMobileRegistrationReady(enabled: boolean, db: mongo.Db | undefined): Promise<void> {
  if (!enabled) return;
  if (!db || !(await inspect(db)).ready) throw new Error("Mobile registration migration prerequisites are missing");
}

export async function runStudentsV2Migration(db: mongo.Db, options: IStudentsMigrationArguments) {
  if (options.mode !== "apply" && options.mode !== "dry-run" && options.mode !== "verify") throw new Error("Invalid migration mode");
  parseStudentsV2Arguments(["--mode", "dry-run", "--database", options.database, "--confirm-database", options.database, "--replica-set", options.replicaSet]);
  if (db.databaseName !== options.database || options.apply?.sessionReviewFile) throw new Error("Invalid migration target");
  if (options.mode === "apply") await verifyApplyPrerequisites(options);
  const before = await inspect(db, options.replicaSet);
  if (options.mode !== "apply" || before.blockers.length) return { mode: options.mode, ...before };
  await rejectRevisedAdmissionsForLegacyApply(db);
  for (const index of before.plan.missing) await db.collection(index.collection).createIndex(index.key, studentsIndexOptions(index));
  const installed = await inspect(db, options.replicaSet);
  if (installed.plan.missing.length || installed.blockers.length) throw new Error("Revised index verification failed");
  // Maintenance authorization requires traffic to remain disabled. Only legacy self-registration data is affected.
  const now = new Date();
  if (installed.legacy.sessions) await db.collection("registration_draft_sessions").updateMany(legacySession, { $set: { revokedAt: now, updatedAt: now } });
  if (installed.legacy.challenges) await db.collection("otp_challenges").updateMany(legacyOtp, { $set: { status: OtpStatus.INVALIDATED, otpHash: null, proofExpiresAt: null, updatedAt: now } });
  if (installed.legacy.drafts) await db.collection("student_registration_drafts").updateMany(legacyDraft, [{ $set: { status: RegistrationDraftStatus.CANCELLED,
    verifiedContacts: null, handoffInformation: null, purgeAt: { $min: ["$purgeAt", "$expiresAt"] }, updatedAt: now } }]);
  return { mode: options.mode, ...await inspect(db, options.replicaSet) };
}
