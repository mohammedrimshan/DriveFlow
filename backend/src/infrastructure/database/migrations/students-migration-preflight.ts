import { createHash } from "node:crypto";
import type { mongo } from "mongoose";
import { z } from "zod";

import {
  AccountStatus,
  AddressMode,
  OtpChannel,
  RegistrationSource,
  UserRole,
  VerificationStatus,
} from "../../../shared/constants/enums/index.js";
import {
  CANONICAL_INDIAN_MOBILE_PATTERN,
  INDIAN_MOBILE_INPUT_PATTERN,
} from "../../../shared/validators/indian-mobile.validator.js";
import { STUDENTS_MIGRATION_VERSION } from "./students-migration-arguments.js";
import { INITIAL_SECURITY_VERSION } from "./students-migration-backfill.js";
import {
  countUnsafeUniqueIndexKeys, inspectStudentsIndexes, LIVE_OTP_STATUSES, STUDENTS_COLLECTIONS,
} from "./students-migration-indexes.js";

const usersCollection = "users";
const sessionsCollection = "sessions";
const profilesCollection = "student_profiles";

function hasType(field: string, type: string): mongo.Document {
  return { $eq: [{ $type: field }, type] };
}

function stringOrEmpty(field: string): mongo.Document {
  return { $cond: [hasType(field, "string"), field, ""] };
}

function regexMatches(field: string, regex: RegExp): mongo.Document {
  return { $regexMatch: { input: stringOrEmpty(field), regex } };
}

function validSecurityVersion(field: string): mongo.Document {
  return { $cond: [{ $isNumber: field }, {
    $and: [
      { $gte: [field, 1] },
      { $lte: [field, Number.MAX_SAFE_INTEGER] },
      { $eq: [field, { $trunc: field }] },
    ],
  }, false] };
}

function countIf(expression: mongo.Document): mongo.Document {
  return { $sum: { $cond: [expression, 1, 0] } };
}

function isStudent(): mongo.Document {
  return { $eq: ["$role", UserRole.STUDENT] };
}

function isVerifiedStudent(): mongo.Document {
  return { $and: [isStudent(), { $eq: ["$isPhoneVerified", true] }] };
}

const canonicalEmail = "$migrationEmail";
const canonicalPhone = "$migrationPhone";
const validEmail = regexMatches(canonicalEmail, z.regexes.email);
const validPhone = regexMatches(canonicalPhone, CANONICAL_INDIAN_MOBILE_PATTERN);

function normalizeContacts(): mongo.Document[] {
  return [
    { $set: {
      migrationEmail: { $toLower: { $trim: { input: stringOrEmpty("$email") } } },
      migrationPhoneInput: { $trim: { input: stringOrEmpty("$phone"), chars: " " } },
    } },
    { $set: {
      migrationCompactPhone: { $replaceAll: {
        input: { $replaceAll: { input: "$migrationPhoneInput", find: " ", replacement: "" } },
        find: "-",
        replacement: "",
      } },
    } },
    { $set: {
      migrationPhone: { $cond: [
        { $and: [
          regexMatches("$migrationPhoneInput", INDIAN_MOBILE_INPUT_PATTERN),
          { $not: [regexMatches("$migrationPhoneInput", /[^0-9+ -]/)] },
        ] },
        { $cond: [
          regexMatches("$migrationCompactPhone", /^[0-9]{10}$/),
          { $concat: ["+91", "$migrationCompactPhone"] },
          "$migrationCompactPhone",
        ] },
        null,
      ] },
    } },
  ];
}

async function countPipeline(collection: mongo.Collection, pipeline: mongo.Document[]): Promise<number> {
  const result = await collection.aggregate<{ count: number }>([...pipeline, { $count: "count" }]).next();
  return result?.count ?? 0;
}

async function duplicateGroups(
  users: mongo.Collection, field: string, condition: mongo.Document,
): Promise<number> {
  return countPipeline(users, [
    ...normalizeContacts(),
    { $match: { $expr: condition } },
    { $group: { _id: field, identifierUseCount: { $sum: 1 } } },
    { $match: { identifierUseCount: { $gt: 1 } } },
  ]);
}

async function inspectUsers(users: mongo.Collection) {
  const defaults = {
    incompatibleUsers: 0,
    nonCanonicalEmails: 0,
    nonCanonicalVerifiedStudentPhones: 0,
    usersMissingSecurityVersion: 0,
    usersWithInvalidSecurityVersion: 0,
  };
  const incompatible = { $or: [
    { $not: [hasType("$_id", "objectId")] },
    { $not: [{ $in: ["$role", Object.values(UserRole)] }] },
    { $not: [{ $in: ["$accountStatus", Object.values(AccountStatus)] }] },
    { $not: [{ $in: ["$verificationStatus", Object.values(VerificationStatus)] }] },
    { $not: [regexMatches("$passwordHash", /^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$/)] },
    { $not: [hasType("$isEmailVerified", "bool")] },
    { $not: [hasType("$isPhoneVerified", "bool")] },
    { $and: [hasType("$email", "string"), { $not: [validEmail] }] },
    { $not: [{ $in: [{ $type: "$email" }, ["string", "null", "missing"]] }] },
    { $not: [{ $in: [{ $type: "$phone" }, ["string", "null", "missing"]] }] },
    { $and: [{ $eq: ["$isEmailVerified", true] }, { $not: [validEmail] }] },
    { $and: [{ $eq: ["$isPhoneVerified", true] }, { $not: [validPhone] }] },
    { $not: [{ $or: [validEmail, { $and: [isVerifiedStudent(), validPhone] }] }] },
  ] };
  return await users.aggregate<typeof defaults>([
    ...normalizeContacts(),
    { $group: {
      _id: null,
      incompatibleUsers: countIf(incompatible),
      nonCanonicalEmails: countIf({ $and: [validEmail, { $ne: ["$email", canonicalEmail] }] }),
      nonCanonicalVerifiedStudentPhones: countIf({
        $and: [isVerifiedStudent(), validPhone, { $ne: ["$phone", canonicalPhone] }],
      }),
      usersMissingSecurityVersion: countIf(hasType("$securityVersion", "missing")),
      usersWithInvalidSecurityVersion: countIf({
        $and: [{ $not: [hasType("$securityVersion", "missing")] }, { $not: [validSecurityVersion("$securityVersion")] }],
      }),
    } },
    { $project: { _id: 0 } },
  ]).next() ?? defaults;
}

async function inspectSessions(sessions: mongo.Collection, now: Date) {
  const defaults = {
    incompatibleActiveSessions: 0,
    activeSessionsMissingSecurityVersion: 0,
    activeSessionsWithInvalidSecurityVersion: 0,
    activeSessionsWithMismatchedSecurityVersion: 0,
    activeSessionsThatCouldBeReactivatedByUserBackfill: 0,
    legacySessionsMeetingVersionOnePrerequisites: 0,
  };
  const compatibleSession = { $and: [
    regexMatches("$_id", /^.+$/),
    hasType("$userId", "objectId"),
    { $eq: [{ $size: "$migrationUsers" }, 1] },
    regexMatches("$refreshTokenHash", /^[a-fA-F0-9]{64}$/),
  ] };
  return await sessions.aggregate<typeof defaults>([
    { $match: { expiresAt: { $gt: now }, revokedAt: null } },
    { $lookup: {
      from: usersCollection,
      localField: "userId",
      foreignField: "_id",
      pipeline: [{ $project: { _id: 1, accountStatus: 1, securityVersion: 1 } }],
      as: "migrationUsers",
    } },
    { $set: { migrationUser: { $first: "$migrationUsers" } } },
    { $group: {
      _id: null,
      incompatibleActiveSessions: countIf({ $not: [compatibleSession] }),
      activeSessionsMissingSecurityVersion: countIf(hasType("$securityVersion", "missing")),
      // This is a candidate count, not evidence that legacy credentials were current at issuance.
      legacySessionsMeetingVersionOnePrerequisites: countIf({ $and: [
        compatibleSession,
        hasType("$securityVersion", "missing"),
        hasType("$revokedAt", "null"),
        hasType("$expiresAt", "date"),
        { $eq: ["$migrationUser.accountStatus", AccountStatus.ACTIVE] },
        hasType("$createdAt", "date"),
        hasType("$updatedAt", "date"),
        { $lte: ["$createdAt", "$updatedAt"] },
        { $lte: ["$updatedAt", now] },
        { $or: [
          { $eq: ["$migrationUser.securityVersion", INITIAL_SECURITY_VERSION] },
          hasType("$migrationUser.securityVersion", "missing"),
        ] },
      ] }),
      activeSessionsWithInvalidSecurityVersion: countIf({
        $and: [{ $not: [hasType("$securityVersion", "missing")] }, { $not: [validSecurityVersion("$securityVersion")] }],
      }),
      activeSessionsThatCouldBeReactivatedByUserBackfill: countIf({ $and: [
        compatibleSession,
        { $eq: ["$securityVersion", INITIAL_SECURITY_VERSION] },
        hasType("$migrationUser.securityVersion", "missing"),
      ] }),
      activeSessionsWithMismatchedSecurityVersion: countIf({
        $and: [
          { $ne: ["$migrationUser.accountStatus", AccountStatus.BLOCKED] },
          validSecurityVersion("$securityVersion"),
          validSecurityVersion("$migrationUser.securityVersion"),
          { $ne: ["$securityVersion", "$migrationUser.securityVersion"] },
        ],
      }),
    } },
    { $project: { _id: 0 } },
  ]).next() ?? defaults;
}

async function inspectInconsistentApprovedStudents(users: mongo.Collection) {
  const details = "$migrationProfile.personalDetails";
  const vehicleIds = "$migrationProfile.selectedVehicleClassIds";
  const validVehicleIds = { $cond: [{ $isArray: vehicleIds }, { $and: [
    { $gt: [{ $size: vehicleIds }, 0] },
    { $eq: [{ $size: vehicleIds }, { $size: { $setUnion: [vehicleIds, []] } }] },
    { $allElementsTrue: [{ $map: { input: vehicleIds, in: hasType("$$this", "objectId") } }] },
  ] }, false] };
  const invalidAddress = (path: string) => ({ $not: [{ $and: [
    hasType(path, "object"),
    hasType(path + ".countryId", "objectId"),
    { $in: [path + ".mode", Object.values(AddressMode)] },
    regexMatches(path + ".addressLine1", /\S/),
    regexMatches(path + ".pincode", /^[0-9]{6}$/),
  ] }] });
  const pipeline = [
    { $match: { role: UserRole.STUDENT, verificationStatus: VerificationStatus.APPROVED } },
    { $lookup: {
      from: profilesCollection,
      localField: "_id",
      foreignField: "userId",
      pipeline: [{ $project: {
        personalDetails: 1, presentAddress: 1, permanentAddress: 1,
        selectedVehicleClassIds: 1, registrationProgress: 1,
      } }],
      as: "migrationProfiles",
    } },
    { $set: { migrationProfile: { $first: "$migrationProfiles" } } },
    { $match: { $expr: { $or: [
      { $ne: [{ $size: "$migrationProfiles" }, 1] },
      { $not: [regexMatches(details + ".firstName", /\S/)] },
      { $not: [hasType(details + ".dateOfBirth", "date")] },
      { $not: [hasType(details + ".countryOfBirthId", "objectId")] },
      { $not: [hasType(details + ".qualificationId", "objectId")] },
      invalidAddress("$migrationProfile.presentAddress"),
      invalidAddress("$migrationProfile.permanentAddress"),
      { $not: [validVehicleIds] },
      { $ne: ["$migrationProfile.registrationProgress.personalDetailsCompleted", true] },
      { $ne: ["$migrationProfile.registrationProgress.addressDetailsCompleted", true] },
      { $ne: ["$migrationProfile.registrationProgress.vehicleClassesCompleted", true] },
      { $ne: ["$isPhoneVerified", true] },
      { $not: [regexMatches("$phone", CANONICAL_INDIAN_MOBILE_PATTERN)] },
    ] } } },
  ];
  const count = await countPipeline(users, pipeline);
  const referenceLimit = 100;
  const references: string[] = [];
  if (count > 0) {
    for await (const { _id } of users.aggregate([
      ...pipeline, { $project: { _id: 1 } }, { $sort: { _id: 1 } }, { $limit: referenceLimit },
    ])) {
      references.push(createHash("sha256").update(String(_id)).digest("hex"));
    }
  }
  return { count, references, truncated: count > referenceLimit };
}

async function countMissingProfiles(users: mongo.Collection, hasProfiles: boolean): Promise<number> {
  if (!hasProfiles) return users.countDocuments({ role: UserRole.STUDENT });
  return countPipeline(users, [
    { $match: { role: UserRole.STUDENT } },
    { $lookup: {
      from: profilesCollection,
      localField: "_id",
      foreignField: "userId",
      pipeline: [{ $limit: 1 }, { $project: { _id: 1 } }],
      as: "migrationProfiles",
    } },
    { $match: { migrationProfiles: { $size: 0 } } },
  ]);
}

async function countProfilesWithoutStudentUser(profiles: mongo.Collection): Promise<number> {
  return countPipeline(profiles, [
    { $lookup: {
      from: usersCollection,
      localField: "userId",
      foreignField: "_id",
      pipeline: [{ $match: { role: UserRole.STUDENT } }, { $project: { _id: 1 } }],
      as: "migrationStudentUsers",
    } },
    { $match: { $expr: { $or: [
      { $not: [hasType("$userId", "objectId")] },
      { $ne: [{ $size: "$migrationStudentUsers" }, 1] },
    ] } } },
  ]);
}

function countInvalidProfiles(profiles: mongo.Collection): Promise<number> {
  return countPipeline(profiles, [{ $match: { $expr: { $not: [{ $and: [
    { $in: ["$registrationSource", Object.values(RegistrationSource)] },
    { $in: [{ $type: "$registeredBy" }, ["objectId", "null"]] },
    validSecurityVersion("$revision"),
    hasType("$createdAt", "date"),
    hasType("$updatedAt", "date"),
    { $isArray: "$selectedVehicleClassIds" },
    hasType("$registrationProgress.personalDetailsCompleted", "bool"),
    hasType("$registrationProgress.addressDetailsCompleted", "bool"),
    hasType("$registrationProgress.vehicleClassesCompleted", "bool"),
  ] }] } } }]);
}

export function incompatibleLiveOtpFilter(legacyIndexPresent: boolean): mongo.Document {
  const live = { status: { $in: LIVE_OTP_STATUSES } };
  if (legacyIndexPresent) return live;
  return { ...live, $expr: { $not: [{ $and: [
    { $in: ["$channel", Object.values(OtpChannel)] },
    regexMatches("$bindingDigest", /^[a-f0-9]{64}$/),
  ] }] } };
}

export async function inspectStudentsMigration(db: mongo.Db, confirmedDatabase: string, replicaSet: string) {
  if (db.databaseName !== confirmedDatabase) {
    throw new Error("Migration database confirmation does not match the selected database.");
  }

  const hello = await db.command({ hello: 1 });
  if (hello.setName !== replicaSet || hello.isWritablePrimary !== true || hello.msg === "isdbgrid" ||
    !(hello.logicalSessionTimeoutMinutes > 0) || !(hello.maxWireVersion >= 17)) {
    throw new Error("Migration requires the confirmed MongoDB 6.0+ replica-set primary.");
  }

  const { featureCompatibilityVersion: fcv } = await db.admin().command({ getParameter: 1, featureCompatibilityVersion: 1 });
  if (!fcv || typeof fcv.version !== "string" || !/^\d+\.\d+$/.test(fcv.version) ||
    Number(fcv.version.split(".")[0]) < 6 || fcv.targetVersion !== undefined || fcv.previousVersion !== undefined) {
    throw new Error("Migration requires a stable feature compatibility version of 6.0 or later.");
  }

  const catalog = await db.listCollections({}, { nameOnly: false }).toArray();
  const collections = new Set(catalog.map(({ name }) => name));
  // A6-04: the historical migration must never reinterpret revised registration or OTP data.
  const revisedRecords = await Promise.all([
    { name: "otp_challenges", filter: { $or: [{ policyVersion: { $exists: true } }, { bindingVersion: { $exists: true } }] } },
    { name: "student_registration_drafts", filter: { $or: [{ policyVersion: { $exists: true } }, { verifiedMobile: { $exists: true } }, { selectedCourse: { $exists: true } }] } },
    { name: "registration_draft_sessions", filter: { scope: { $in: ["MOBILE_VERIFICATION", "MOBILE_VERIFIED_REGISTRATION"] } } },
    { name: "student_profiles", filter: { originatingDraftId: { $exists: true } } },
  ].map(({ name, filter }) => collections.has(name) ? countPipeline(db.collection(name), [{ $match: filter }]) : 0));
  const mixedVersionRecords = revisedRecords.reduce((total, count) => total + count, 0);
  const existingRequired = [usersCollection, sessionsCollection, "master_data", "locations"];
  if (!existingRequired.every((name) => collections.has(name))) {
    throw new Error("Migration requires the existing Auth and Master Data collections.");
  }
  const involved = new Set([...existingRequired, ...STUDENTS_COLLECTIONS]);
  if (catalog.some(({ name, type, options }) => involved.has(name) &&
    (type !== "collection" || options?.timeseries || options?.capped || options?.clusteredIndex ||
      (options?.collation && options.collation.locale !== "simple")))) {
    throw new Error("Migration found incompatible collection options.");
  }
  const users = db.collection(usersCollection);
  const userCounts = await inspectUsers(users);
  const { legacySessionsMeetingVersionOnePrerequisites, ...sessionCounts } =
    await inspectSessions(db.collection(sessionsCollection), new Date());
  const duplicateEmailGroups = await duplicateGroups(users, canonicalEmail, validEmail);
  const duplicateVerifiedStudentPhoneGroups = await duplicateGroups(users, canonicalPhone, {
    $and: [isVerifiedStudent(), validPhone],
  });
  const missingStudentProfiles = await countMissingProfiles(users, collections.has(profilesCollection));
  const manualReconciliation = await inspectInconsistentApprovedStudents(users);
  const approvedStudentsRequiringManualReconciliation = manualReconciliation.count;
  const profilesWithoutStudentUser = collections.has(profilesCollection)
    ? await countProfilesWithoutStudentUser(db.collection(profilesCollection))
    : 0;
  const invalidProfiles = collections.has(profilesCollection) ? await countInvalidProfiles(db.collection(profilesCollection)) : 0;
  const { indexPlan, create, retirement, legacyEmailIndexes, legacyOtpIndexes } = await inspectStudentsIndexes(db, collections);
  const unsafeUniqueIndexKeys = await countUnsafeUniqueIndexKeys(db, collections);
  const incompatibleLiveOtpChallenges = collections.has("otp_challenges")
    ? await db.collection("otp_challenges").countDocuments(incompatibleLiveOtpFilter(legacyOtpIndexes > 0))
    : 0;
  const missingCollections = STUDENTS_COLLECTIONS.filter((name) => !collections.has(name));
  const incompatibleIndexes = indexPlan.filter((index) =>
    index.incompatible || (!index.present && !create.some((planned) =>
      planned.collection === index.collection && planned.name === index.index)),
  ).length;

  const counters = {
    ...userCounts,
    ...sessionCounts,
    duplicateEmailGroups,
    duplicateVerifiedStudentPhoneGroups,
    missingStudentProfiles,
    profilesWithoutStudentUser,
    invalidProfiles,
    approvedStudentsRequiringManualReconciliation,
    legacyEmailIndexes,
    legacyOtpIndexes,
    unsafeUniqueIndexKeys,
    incompatibleIndexes,
    incompatibleLiveOtpChallenges,
  };
  const blocking = {
    mixedVersionRecords,
    incompatibleUsers: userCounts.incompatibleUsers,
    nonCanonicalEmails: userCounts.nonCanonicalEmails,
    nonCanonicalVerifiedStudentPhones: userCounts.nonCanonicalVerifiedStudentPhones,
    usersWithInvalidSecurityVersion: userCounts.usersWithInvalidSecurityVersion,
    incompatibleActiveSessions: sessionCounts.incompatibleActiveSessions,
    activeSessionsWithInvalidSecurityVersion: sessionCounts.activeSessionsWithInvalidSecurityVersion,
    activeSessionsThatCouldBeReactivatedByUserBackfill: sessionCounts.activeSessionsThatCouldBeReactivatedByUserBackfill,
    duplicateEmailGroups,
    duplicateVerifiedStudentPhoneGroups,
    profilesWithoutStudentUser,
    invalidProfiles,
    approvedStudentsRequiringManualReconciliation,
    unsafeUniqueIndexKeys,
    incompatibleIndexes,
  };
  const blockers = Object.entries(blocking).filter(([, count]) => count > 0).map(([name]) => name);
  return {
    version: STUDENTS_MIGRATION_VERSION,
    counters,
    blockers,
    manualReconciliation,
    migrationPlan: {
      userSecurityVersionBackfill: {
        missing: userCounts.usersMissingSecurityVersion, initialValue: INITIAL_SECURITY_VERSION,
      },
      activeSessionsRequiringEligibilityReview: sessionCounts.activeSessionsMissingSecurityVersion,
      legacySessionsMeetingVersionOnePrerequisites,
      studentProfileBackfill: {
        missing: missingStudentProfiles,
        matchBy: "userId",
        insertOnly: { registrationSource: RegistrationSource.LEGACY, registeredBy: null },
      },
      collectionsToCreate: missingCollections,
      indexesToCreate: create,
      indexesToRetire: retirement,
      incompatibleLiveOtpChallenges,
      applyPrerequisites: [
        "Verify the backup and confirm the maintenance window before any writes.",
        "Verify the replacement email uniqueness guard before removing any legacy index.",
        "Verify the channel-aware challenge index and retire incompatible live challenges before enabling dual delivery.",
        "Create and verify the unique student profile userId index before profile upserts.",
        "Reconcile inconsistent approved accounts without altering their approved status automatically.",
        "Confirm legacy session provenance before any session version backfill.",
      ],
    },
    indexPlan,
    dataAndIndexChecksPassed: blockers.length === 0 && userCounts.usersMissingSecurityVersion === 0 &&
      missingStudentProfiles === 0 && missingCollections.length === 0 && retirement.length === 0 &&
      incompatibleLiveOtpChallenges === 0 && indexPlan.every((index) => index.present),
  };
}
