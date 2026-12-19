import { mongo } from "mongoose";
import { z } from "zod";

import { AccountStatus, RegistrationSource, UserRole } from "../../../shared/constants/enums/index.js";

export const INITIAL_SECURITY_VERSION = 1;

type LegacyUserVersion = { securityVersion?: number };

export function buildUserVersionBackfill(): mongo.UpdateManyModel<LegacyUserVersion> {
  return {
    filter: { securityVersion: { $exists: false } },
    update: { $set: { securityVersion: INITIAL_SECURITY_VERSION } },
  };
}

export function buildLegacyStudentProfileUpsert(userId: mongo.ObjectId, now: Date) {
  return {
    filter: { userId },
    update: { $setOnInsert: {
      userId,
      registrationSource: RegistrationSource.LEGACY,
      registeredBy: null,
      personalDetails: null,
      presentAddress: null,
      permanentAddress: null,
      selectedVehicleClassIds: [],
      registrationProgress: {
        personalDetailsCompleted: false,
        addressDetailsCompleted: false,
        vehicleClassesCompleted: false,
      },
      reviewInformation: null,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    } },
    upsert: true,
  };
}

const date = z.iso.datetime().transform((value) => new Date(value));
const sessionReview = z.strictObject({
  sessionId: z.string().min(1).max(128),
  userId: z.string().length(24).regex(/^[a-f0-9]+$/),
  sessionUpdatedAt: date,
  userUpdatedAt: date,
  currentAtIssuanceVerified: z.literal(true),
});
export type ReviewedSession = z.output<typeof sessionReview>;

export function parseSessionReview(input: unknown, database: string, replicaSet: string): ReviewedSession[] {
  const result = z.strictObject({
    database: z.literal(database),
    replicaSet: z.literal(replicaSet),
    sessions: z.array(sessionReview),
  }).safeParse(input);
  if (!result.success || new Set(result.data.sessions.map(({ sessionId }) => sessionId)).size !== result.data.sessions.length) {
    throw new Error("Invalid reviewed session manifest.");
  }
  return result.data.sessions;
}

export function eligibleLegacySession(
  session: mongo.Document,
  user: mongo.Document,
  review: ReviewedSession,
  now: Date,
): boolean {
  return session._id === review.sessionId && session.userId instanceof mongo.ObjectId &&
    session.userId.toHexString() === review.userId && user._id instanceof mongo.ObjectId &&
    user._id.equals(session.userId) && user.accountStatus === AccountStatus.ACTIVE &&
    user.securityVersion === INITIAL_SECURITY_VERSION && !Object.hasOwn(session, "securityVersion") &&
    review.currentAtIssuanceVerified === true && session.revokedAt === null &&
    session.createdAt instanceof Date && session.updatedAt instanceof Date &&
    session.createdAt <= session.updatedAt && session.updatedAt <= now &&
    session.updatedAt.getTime() === review.sessionUpdatedAt.getTime() &&
    user.updatedAt instanceof Date && user.updatedAt.getTime() === review.userUpdatedAt.getTime() &&
    typeof session.refreshTokenHash === "string" && session.refreshTokenHash.length === 64 &&
    !/[^a-f0-9]/i.test(session.refreshTokenHash) && session.expiresAt instanceof Date && session.expiresAt > now;
}

export async function backfillStudentsData(db: mongo.Db, reviews: readonly ReviewedSession[]) {
  const users = db.collection<LegacyUserVersion>("users");
  const sessions = db.collection<{ _id: string } & mongo.Document>("sessions");
  const profiles = db.collection("student_profiles");
  const userUpdate = buildUserVersionBackfill();
  const usersBackfilled = (await users.updateMany(userUpdate.filter, userUpdate.update)).modifiedCount;
  let sessionsBackfilled = 0;
  const projection = { userId: 1, refreshTokenHash: 1, createdAt: 1, updatedAt: 1, revokedAt: 1, expiresAt: 1, securityVersion: 1 };
  for (const review of reviews) {
    const session = await sessions.findOne({ _id: review.sessionId }, { projection });
    const user = await users.findOne({ _id: new mongo.ObjectId(review.userId) }, {
      projection: { accountStatus: 1, securityVersion: 1, updatedAt: 1 },
    });
    if (!session || !user || !eligibleLegacySession(session, user, review, new Date())) continue;
    sessionsBackfilled += (await sessions.updateOne({
      _id: session._id, userId: session.userId, updatedAt: session.updatedAt, refreshTokenHash: session.refreshTokenHash,
      revokedAt: { $type: "null" }, expiresAt: { $eq: session.expiresAt, $gt: new Date() },
      securityVersion: { $exists: false },
    }, { $set: { securityVersion: INITIAL_SECURITY_VERSION } })).modifiedCount;
  }

  let profilesCreated = 0;
  const now = new Date();
  for await (const { _id } of db.collection("users").find({ role: UserRole.STUDENT }, { projection: { _id: 1 } })) {
    const { filter, update, upsert } = buildLegacyStudentProfileUpsert(_id, now);
    profilesCreated += (await profiles.updateOne(filter, update, { upsert })).upsertedCount;
  }
  return { usersBackfilled, sessionsBackfilled, profilesCreated };
}
