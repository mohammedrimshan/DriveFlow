import { isDeepStrictEqual } from "node:util";
import type { mongo } from "mongoose";

import {
  OtpStatus,
  ProfileChangeRequestStatus,
  UserRole,
} from "../../../shared/constants/enums/index.js";

export interface IPlannedIndex {
  collection: string;
  name?: string;
  key: Readonly<Record<string, 1 | -1>>;
  unique?: true;
  partialFilterExpression?: mongo.Document;
  expireAfterSeconds?: 0;
}

export function studentsIndexOptions(index: IPlannedIndex): mongo.CreateIndexesOptions {
  return {
    commitQuorum: "votingMembers",
    ...(index.name === undefined ? {} : { name: index.name }),
    ...(index.unique === undefined ? {} : { unique: index.unique }),
    ...(index.partialFilterExpression === undefined ? {} : { partialFilterExpression: index.partialFilterExpression }),
    ...(index.expireAfterSeconds === undefined ? {} : { expireAfterSeconds: index.expireAfterSeconds }),
  };
}

// Versioned verification baseline. Importing it does not register Mongoose models.
const plannedIndexes: readonly IPlannedIndex[] = [
  { collection: "users", name: "uq_users_email", key: { email: 1 }, unique: true, partialFilterExpression: { email: { $type: "string" } } },
  { collection: "users", name: "uq_users_verified_student_phone", key: { phone: 1 }, unique: true, partialFilterExpression: {
    role: UserRole.STUDENT, isPhoneVerified: true, phone: { $type: "string" },
  } },
  { collection: "users", key: { role: 1, verificationStatus: 1 } },
  { collection: "sessions", key: { expiresAt: 1 }, expireAfterSeconds: 0 },
  { collection: "sessions", key: { userId: 1, revokedAt: 1 } },
  { collection: "student_profiles", name: "uq_student_profiles_user", key: { userId: 1 }, unique: true },
  { collection: "student_profiles", name: "idx_student_profiles_registrar", key: { registeredBy: 1, createdAt: -1 } },
  { collection: "student_registration_drafts", name: "idx_registration_drafts_staff_status", key: { createdByUserId: 1, status: 1, updatedAt: -1 } },
  { collection: "student_registration_drafts", name: "uq_registration_draft_handoff", key: { "handoffInformation.tokenHash": 1 }, unique: true,
    partialFilterExpression: { "handoffInformation.tokenHash": { $type: "string" } },
  },
  { collection: "student_registration_drafts", name: "uq_registration_draft_activated_user", key: { activatedUserId: 1 }, unique: true,
    partialFilterExpression: { activatedUserId: { $type: "objectId" } },
  },
  { collection: "student_registration_drafts", name: "ttl_registration_drafts", key: { purgeAt: 1 }, expireAfterSeconds: 0 },
  { collection: "registration_draft_sessions", name: "uq_draft_session_credential", key: { credentialHash: 1 }, unique: true },
  { collection: "registration_draft_sessions", name: "idx_draft_sessions_revocation", key: { draftId: 1, revokedAt: 1 } },
  { collection: "registration_draft_sessions", name: "ttl_draft_sessions", key: { expiresAt: 1 }, expireAfterSeconds: 0 },
  { collection: "profile_change_requests", name: "uq_active_profile_change_request", key: { studentProfileId: 1 }, unique: true,
    partialFilterExpression: { status: { $in: [
      ProfileChangeRequestStatus.PENDING, ProfileChangeRequestStatus.UNDER_REVIEW, ProfileChangeRequestStatus.AWAITING_CONFIRMATION,
    ] } },
  },
  { collection: "profile_change_requests", name: "idx_profile_change_history", key: { studentProfileId: 1, createdAt: -1 } },
  { collection: "profile_change_requests", name: "idx_profile_change_review_queue", key: { status: 1, submittedAt: 1 } },
  { collection: "otp_challenges", name: "uq_otp_live_challenge_channel", key: { subjectType: 1, subjectId: 1, purpose: 1, channel: 1 }, unique: true,
    partialFilterExpression: { status: { $in: [OtpStatus.PENDING_DELIVERY, OtpStatus.ACTIVE, OtpStatus.VERIFIED] } },
  },
  { collection: "otp_challenges", name: "ttl_otp_challenges", key: { purgeAt: 1 }, expireAfterSeconds: 0 },
  { collection: "otp_rate_limits", name: "uq_otp_rate_limit_bucket", key: { scopeType: 1, scopeKey: 1, limitType: 1 }, unique: true },
  { collection: "otp_rate_limits", name: "ttl_otp_rate_limits", key: { purgeAt: 1 }, expireAfterSeconds: 0 },
];

function sameKey(actual: mongo.IndexDescriptionInfo, planned: Pick<IPlannedIndex, "key">): boolean {
  return isDeepStrictEqual(Object.entries(actual.key), Object.entries(planned.key));
}

function standardOptions(actual: mongo.IndexDescriptionInfo): boolean {
  return !actual.sparse && !actual.hidden && !actual.collation;
}

function matchesIndex(actual: mongo.IndexDescriptionInfo, planned: IPlannedIndex): boolean {
  return (planned.name === undefined || actual.name === planned.name) && sameKey(actual, planned) &&
    Boolean(actual.unique) === Boolean(planned.unique) && standardOptions(actual) &&
    isDeepStrictEqual(actual.partialFilterExpression, planned.partialFilterExpression) &&
    actual.expireAfterSeconds === planned.expireAfterSeconds;
}

export const STUDENTS_COLLECTIONS = [
  "student_profiles", "student_registration_drafts", "registration_draft_sessions",
  "profile_change_requests", "otp_challenges", "otp_rate_limits",
] as const;

export const LIVE_OTP_STATUSES = [OtpStatus.PENDING_DELIVERY, OtpStatus.ACTIVE, OtpStatus.VERIFIED];

export function planStudentsIndexes(indexes: ReadonlyMap<string, readonly mongo.IndexDescriptionInfo[]>) {
  const email = (indexes.get("users") ?? []).filter((index) =>
    index.name === "email_1" && sameKey(index, { key: { email: 1 } }) &&
    index.unique && standardOptions(index) && index.partialFilterExpression === undefined &&
    index.expireAfterSeconds === undefined,
  );
  const otp = (indexes.get("otp_challenges") ?? []).filter((index) =>
    typeof index.name === "string" && index.name.length > 0 && index.name !== "uq_otp_live_challenge_channel" &&
    index.unique && standardOptions(index) && index.expireAfterSeconds === undefined &&
    sameKey(index, { key: { subjectType: 1, subjectId: 1, purpose: 1 } }) &&
    (index.partialFilterExpression === undefined || isDeepStrictEqual(index.partialFilterExpression, {
      status: { $in: LIVE_OTP_STATUSES },
    })),
  );
  const retirement = [
    ...email.map(() => ({ collection: "users", name: "email_1" })),
    ...otp.flatMap(({ name }) => name === undefined ? [] : [{ collection: "otp_challenges", name }]),
  ];
  const indexPlan = plannedIndexes.map((index) => {
    const current = indexes.get(index.collection) ?? [];
    const present = current.some((actual) => matchesIndex(actual, index));
    const incompatible = current.some((actual) => {
      if (matchesIndex(actual, index) || retirement.some((legacy) =>
        legacy.collection === index.collection && legacy.name === actual.name)) return false;
      if (index.name === actual.name) return true;
      if (index.name === "uq_otp_live_challenge_channel" &&
        sameKey(actual, { key: { subjectType: 1, subjectId: 1, purpose: 1 } })) return true;
      if (index.name === "uq_users_verified_student_phone" && !actual.unique &&
        actual.partialFilterExpression === undefined && actual.expireAfterSeconds === undefined) return false;
      return sameKey(actual, index);
    });
    return { collection: index.collection, index: index.name ?? Object.keys(index.key).join("+"), present, incompatible };
  });
  const create = plannedIndexes.filter((index, position) =>
    index.name !== undefined && !indexPlan[position]?.present && !indexPlan[position]?.incompatible,
  );
  return { indexPlan, create, retirement, legacyEmailIndexes: email.length, legacyOtpIndexes: otp.length };
}

export async function inspectStudentsIndexes(db: mongo.Db, collections: ReadonlySet<string>) {
  const indexes = new Map<string, mongo.IndexDescriptionInfo[]>();
  for (const collection of new Set(plannedIndexes.map((index) => index.collection))) {
    indexes.set(collection, collections.has(collection) ? await db.collection(collection).listIndexes().toArray() : []);
  }
  return planStudentsIndexes(indexes);
}

export async function countUnsafeUniqueIndexKeys(db: mongo.Db, collections: ReadonlySet<string>): Promise<number> {
  let unsafe = 0;
  for (const index of plannedIndexes) {
    if (!index.unique || !collections.has(index.collection)) continue;
    const key = Object.fromEntries(Object.keys(index.key).map((field, position) => [
      "key" + position, { $ifNull: ["$" + field, null] },
    ]));
    const hasArray = { $or: Object.keys(index.key).map((field) => ({ $isArray: "$" + field })) };
    const result = await db.collection(index.collection).aggregate([
      { $match: index.partialFilterExpression ?? {} },
      { $group: { _id: key, count: { $sum: 1 }, array: { $max: { $cond: [hasArray, 1, 0] } } } },
      { $match: { $or: [{ count: { $gt: 1 } }, { array: 1 }] } },
      { $limit: 1 },
    ]).hasNext();
    if (result) unsafe++;
  }
  return unsafe;
}
