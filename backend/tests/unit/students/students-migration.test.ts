import { createHash } from "node:crypto";
import { mkdtemp, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mongo } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import {
  assertStudentsMigrationUri, parseStudentsMigrationArguments,
} from "../../../src/infrastructure/database/migrations/students-migration-arguments.js";
import {
  buildUserVersionBackfill, eligibleLegacySession, parseSessionReview,
} from "../../../src/infrastructure/database/migrations/students-migration-backfill.js";
import {
  LIVE_OTP_STATUSES, planStudentsIndexes, STUDENTS_COLLECTIONS,
} from "../../../src/infrastructure/database/migrations/students-migration-indexes.js";
import { runStudentsMigration } from "../../../src/infrastructure/database/migrations/students-migration-runner.js";
import { AccountStatus, RegistrationSource, UserRole } from "../../../src/shared/constants/enums/index.js";

const target = ["--database", "driveflow", "--confirm-database", "driveflow", "--replica-set", "rs0"];
const options = (mode: "dry-run" | "verify") => parseStudentsMigrationArguments(["--mode", mode, ...target]);
const approvedFlags = ["--maintenance-authorized", "yes", "--restore-verified", "yes"];
const backupContent = "offline test archive";
const backupHash = createHash("sha256").update(backupContent).digest("hex");
const legacyEmail = { name: "email_1", key: { email: 1 }, unique: true };
const legacyOtp = {
  name: "legacy_live_otp", key: { subjectType: 1, subjectId: 1, purpose: 1 }, unique: true,
  partialFilterExpression: { status: { $in: LIVE_OTP_STATUSES } },
};

function fixture(settings: {
  duplicates?: number;
  invalidUsers?: number;
  wrongReplica?: boolean;
  approvedWithoutProfile?: boolean;
  interruptIndexBuild?: boolean;
  versionedSessionWithoutUserVersion?: boolean;
} = {}) {
  const userId = new mongo.ObjectId();
  const profiles = new Map<string, mongo.Document>();
  const events: string[] = [];
  let userMissingVersion = 1;
  let liveOtp = 1;
  const indexes = new Map<string, mongo.IndexDescriptionInfo[]>([
    ["users", [legacyEmail, { name: "phone_1", key: { phone: 1 } },
      { name: "role_1_verificationStatus_1", key: { role: 1, verificationStatus: 1 } }]],
    ["sessions", [{ name: "expiresAt_1", key: { expiresAt: 1 }, expireAfterSeconds: 0 },
      { name: "userId_1_revokedAt_1", key: { userId: 1, revokedAt: 1 } }]],
    ["master_data", [{ name: "unrelated", key: { code: 1 } }]],
    ["locations", []],
    ["otp_challenges", [legacyOtp]],
  ]);
  const createCollection = vi.fn(async (name: string) => { events.push("collection:" + name); indexes.set(name, []); });
  const command = vi.fn(async () => ({
    setName: settings.wrongReplica ? "unexpected" : "rs0",
    isWritablePrimary: true, logicalSessionTimeoutMinutes: 30, maxWireVersion: 17,
  }));
  const collection = (name: string) => ({
    listIndexes: () => ({ toArray: async () => indexes.get(name) ?? [] }),
    aggregate: (pipeline: mongo.Document[]) => {
      expect(pipeline.every((stage) => !("$out" in stage) && !("$merge" in stage))).toBe(true);
      const json = JSON.stringify(pipeline);
      const last = pipeline.at(-1);
      let row: mongo.Document | null = null;
      if (json.includes("incompatibleUsers")) {
        row = { incompatibleUsers: settings.invalidUsers ?? 0, usersMissingSecurityVersion: userMissingVersion };
      } else if (json.includes("incompatibleActiveSessions")) {
        row = { activeSessionsThatCouldBeReactivatedByUserBackfill: settings.versionedSessionWithoutUserVersion ? 1 : 0 };
      } else if (last?.$count) {
        if (json.includes("identifierUseCount") && json.includes('"_id":"$migrationEmail"')) row = { count: settings.duplicates ?? 0 };
        else if (json.includes('"verificationStatus":"APPROVED"')) row = { count: settings.approvedWithoutProfile ? 1 : 0 };
        else if (json.includes('"migrationProfiles":{"$size":0}')) row = { count: profiles.size === 0 ? 1 : 0 };
      }
      return {
        next: async () => row,
        hasNext: async () => false,
        async *[Symbol.asyncIterator]() {
          if (settings.approvedWithoutProfile && json.includes('"verificationStatus":"APPROVED"')) yield { _id: userId };
        },
      };
    },
    countDocuments: async () => name === "users" ? 1 : name === "otp_challenges" ? liveOtp : 0,
    createIndex: async (key: mongo.IndexDescriptionInfo["key"], indexOptions: mongo.CreateIndexesOptions) => {
      if (settings.interruptIndexBuild && indexOptions.name === "uq_otp_live_challenge_channel") {
        settings.interruptIndexBuild = false;
        throw new Error("Simulated interrupted index build");
      }
      events.push("index:" + indexOptions.name);
      const { name: indexName, unique, partialFilterExpression, expireAfterSeconds } = indexOptions;
      indexes.get(name)?.push({ key, name: indexName, unique, partialFilterExpression, expireAfterSeconds });
    },
    dropIndex: async (indexName: string) => {
      events.push("drop:" + indexName);
      indexes.set(name, (indexes.get(name) ?? []).filter((index) => index.name !== indexName));
    },
    updateMany: async (filter: mongo.Document, update: mongo.Document) => {
      events.push("updateMany:" + name);
      if (name === "users") {
        expect({ filter, update }).toEqual(buildUserVersionBackfill());
        const previous = userMissingVersion;
        userMissingVersion = 0;
        return { modifiedCount: previous };
      }
      const previous = liveOtp;
      liveOtp = 0;
      return { modifiedCount: previous };
    },
    find: (filter: mongo.Document) => {
      expect(filter).toEqual({ role: UserRole.STUDENT });
      return [{ _id: userId }];
    },
    updateOne: async (filter: { userId: mongo.ObjectId }, update: mongo.Document, updateOptions: { upsert: boolean }) => {
      expect(name).toBe("student_profiles");
      expect(updateOptions.upsert).toBe(true);
      expect(Object.keys(update)).toEqual(["$setOnInsert"]);
      const id = filter.userId.toHexString();
      if (profiles.has(id)) return { upsertedCount: 0 };
      profiles.set(id, update.$setOnInsert);
      return { upsertedCount: 1 };
    },
  });
  const db = {
    databaseName: "driveflow",
    command,
    admin: () => ({ command: async () => ({ featureCompatibilityVersion: { version: "6.0" } }) }),
    listCollections: () => ({ toArray: async () => [...indexes.keys()].map((name) => ({ name, type: "collection" })) }),
    collection,
    createCollection,
  } as unknown as mongo.Db;
  return { db, events, profiles, indexes, command, userId };
}

describe("students-v1 migration", () => {
  it("requires exact database and replica confirmation, with apply-only guards", () => {
    expect(options("dry-run")).toEqual({ mode: "dry-run", database: "driveflow", replicaSet: "rs0" });
    expect(() => parseStudentsMigrationArguments(["--mode", "apply", ...target])).toThrow();
    expect(() => parseStudentsMigrationArguments(["--mode", "verify", ...target, ...approvedFlags])).toThrow();
    expect(() => parseStudentsMigrationArguments(["--mode", "dry-run", ...target, "--database", "other"])).toThrow();
    expect(() => parseStudentsMigrationArguments([
      "--mode", "dry-run", "--database", "admin", "--confirm-database", "admin", "--replica-set", "rs0",
    ])).toThrow();
    expect(() => assertStudentsMigrationUri("mongodb://localhost/?replicaSet=rs0", "driveflow")).toThrow();
    expect(() => assertStudentsMigrationUri("mongodb://localhost/other", "driveflow")).toThrow();
    expect(() => assertStudentsMigrationUri("mongodb://localhost/driveflow?replicaSet=rs0", "driveflow")).not.toThrow();
  });

  it("keeps dry-run and failed post-migration verification read-only", async () => {
    const f = fixture();
    const dryRun = await runStudentsMigration(f.db, options("dry-run"));
    expect(dryRun.applied).toBe(false);
    expect(dryRun.counters.usersMissingSecurityVersion).toBe(1);
    expect(dryRun.migrationPlan.collectionsToCreate).toEqual(STUDENTS_COLLECTIONS.filter((name) => name !== "otp_challenges"));
    expect(dryRun.migrationPlan.indexesToRetire.map(({ name }) => name)).toEqual(["email_1", "legacy_live_otp"]);
    expect((await runStudentsMigration(f.db, options("verify"))).dataAndIndexChecksPassed).toBe(false);
    expect(f.events).toEqual([]);
  });

  it("reports duplicate and inconsistent data and rejects an unexpected replica", async () => {
    const f = fixture({ duplicates: 2, invalidUsers: 1, approvedWithoutProfile: true, versionedSessionWithoutUserVersion: true });
    const report = await runStudentsMigration(f.db, options("dry-run"));
    expect(report.blockers).toEqual(expect.arrayContaining([
      "duplicateEmailGroups", "incompatibleUsers", "approvedStudentsRequiringManualReconciliation",
      "activeSessionsThatCouldBeReactivatedByUserBackfill",
    ]));
    expect(report.manualReconciliation.references).toEqual([createHash("sha256").update(String(f.userId)).digest("hex")]);
    expect(JSON.stringify(report)).not.toContain(String(f.userId));
    expect(f.events).toEqual([]);
    await expect(runStudentsMigration(fixture({ wrongReplica: true }).db, options("dry-run"))).rejects.toThrow();
  });

  it("plans both approved partial contact indexes and rejects incompatible definitions", () => {
    const indexes = new Map<string, mongo.IndexDescriptionInfo[]>([
      ["users", [legacyEmail, { name: "phone_1", key: { phone: 1 } }]],
      ["otp_challenges", [legacyOtp]],
    ]);
    const plan = planStudentsIndexes(indexes);
    expect(plan.create).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: "uq_users_email", key: { email: 1 }, unique: true }),
      expect.objectContaining({ name: "uq_users_verified_student_phone", key: { phone: 1 }, unique: true }),
      expect.objectContaining({ name: "uq_otp_live_challenge_channel", key: { subjectType: 1, subjectId: 1, purpose: 1, channel: 1 } }),
    ]));
    indexes.get("users")?.push({ name: "uq_users_email", key: { email: 1 }, unique: false });
    expect(planStudentsIndexes(indexes).indexPlan).toContainEqual(expect.objectContaining({ index: "uq_users_email", incompatible: true }));
  });

  it("permits backfill only for reviewed current version-one legacy sessions", () => {
    const userId = new mongo.ObjectId();
    const date = new Date("2025-01-01T00:00:00.000Z");
    const [review] = parseSessionReview({ database: "driveflow", replicaSet: "rs0", sessions: [{
      sessionId: "test-session", userId: String(userId), sessionUpdatedAt: date.toISOString(),
      userUpdatedAt: date.toISOString(), currentAtIssuanceVerified: true,
    }] }, "driveflow", "rs0");
    if (!review) throw new Error("Test fixture is missing its review");
    const user = { _id: userId, accountStatus: AccountStatus.ACTIVE, updatedAt: date, securityVersion: 1 };
    const session = {
      _id: review.sessionId, userId, createdAt: date, updatedAt: date, revokedAt: null,
      expiresAt: new Date("2027-01-01T00:00:00.000Z"), refreshTokenHash: "a".repeat(64),
    };
    const now = new Date("2026-01-01T00:00:00.000Z");
    expect(eligibleLegacySession(session, user, review, now)).toBe(true);
    expect(eligibleLegacySession(session, { ...user, securityVersion: 2 }, review, now)).toBe(false);
    expect(eligibleLegacySession(session, { ...user, accountStatus: AccountStatus.BLOCKED }, review, now)).toBe(false);
    expect(eligibleLegacySession({ ...session, expiresAt: now }, user, review, now)).toBe(false);
    expect(eligibleLegacySession({ ...session, revokedAt: date }, user, review, now)).toBe(false);
    expect(eligibleLegacySession({ ...session, securityVersion: 1 }, user, review, now)).toBe(false);
    expect(eligibleLegacySession({ ...session, updatedAt: now }, user, review, now)).toBe(false);
  });

  it("checks backup evidence before inspection, then applies and resumes idempotently", async () => {
    const directory = await mkdtemp(join(tmpdir(), "driveflow-migration-test-"));
    try {
      const path = join(directory, "backup.archive");
      await writeFile(path, backupContent);
      const apply = (hash: string) => parseStudentsMigrationArguments([
        "--mode", "apply", ...target, ...approvedFlags, "--backup-file", path, "--backup-sha256", hash,
      ]);
      const f = fixture({ interruptIndexBuild: true });
      await expect(runStudentsMigration(f.db, apply("0".repeat(64)))).rejects.toThrow();
      expect(f.command).not.toHaveBeenCalled();
      expect(f.events).toEqual([]);
      const blocked = fixture({ duplicates: 1 });
      expect((await runStudentsMigration(blocked.db, apply(backupHash))).applied).toBe(false);
      expect(blocked.events).toEqual([]);

      await expect(runStudentsMigration(f.db, apply(backupHash))).rejects.toThrow("Simulated interrupted index build");
      expect(f.indexes.get("users")).toContainEqual(legacyEmail);
      expect(f.indexes.get("otp_challenges")).toContainEqual(legacyOtp);
      expect(f.events.some((event) => event.startsWith("drop:") || event.startsWith("updateMany:"))).toBe(false);
      const report = await runStudentsMigration(f.db, apply(backupHash));
      expect(report.applied).toBe(true);
      expect(report.dataAndIndexChecksPassed).toBe(true);
      expect(f.events.indexOf("index:uq_users_email")).toBeLessThan(f.events.indexOf("drop:email_1"));
      expect(f.events.indexOf("index:uq_otp_live_challenge_channel")).toBeLessThan(f.events.indexOf("drop:legacy_live_otp"));
      expect(f.events.indexOf("index:uq_student_profiles_user")).toBeLessThan(f.events.indexOf("updateMany:users"));
      expect(f.profiles.get(String(f.userId))).toMatchObject({ registrationSource: RegistrationSource.LEGACY, registeredBy: null });
      const saved = f.profiles.get(String(f.userId));
      expect((await runStudentsMigration(f.db, apply(backupHash))).dataAndIndexChecksPassed).toBe(true);
      expect(f.profiles.get(String(f.userId))).toBe(saved);
      expect(f.events.filter((event) => event.startsWith("drop:"))).toEqual(["drop:email_1", "drop:legacy_live_otp"]);
      expect(f.indexes.get("master_data")).toEqual([{ name: "unrelated", key: { code: 1 } }]);
      const before = [...f.events];
      expect((await runStudentsMigration(f.db, options("verify"))).dataAndIndexChecksPassed).toBe(true);
      expect(f.events).toEqual(before);
    } finally {
      await rm(join(directory, "backup.archive"), { force: true });
      await rmdir(directory);
    }
  });
});
