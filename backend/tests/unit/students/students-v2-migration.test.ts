import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { mongo } from "mongoose";
import { describe, expect, it } from "vitest";
import { assertMobileRegistrationReady, parseStudentsV2Arguments, planStudentsV2Indexes, runStudentsV2Migration, STUDENTS_V2_INDEXES } from "../../../src/infrastructure/database/migrations/students-v2-migration.js";
import { planStudentsIndexes, STUDENTS_COLLECTIONS } from "../../../src/infrastructure/database/migrations/students-migration-indexes.js";
import { StudentProfileModel } from "../../../src/modules/students/infrastructure/models/student-profile.model.js";
import { OtpChallengeModel } from "../../../src/modules/otp/infrastructure/models/otp-challenge.model.js";

const target = ["--database", "driveflow_test", "--confirm-database", "driveflow_test", "--replica-set", "rs0"];
const options = parseStudentsV2Arguments(["--mode", "dry-run", ...target]);

function fixture(invalidVersion = false, revisedFinancial = false) {
  const indexes = new Map<string, mongo.IndexDescriptionInfo[]>(["users", "sessions", "master_data", "locations", ...STUDENTS_COLLECTIONS].map((name) => [name, []]));
  for (const index of planStudentsIndexes(new Map()).create) {
    indexes.get(index.collection)!.push({ name: index.name!, key: index.key, unique: index.unique,
      partialFilterExpression: index.partialFilterExpression, expireAfterSeconds: index.expireAfterSeconds });
  }
  indexes.get("users")!.push({ name: "role_1_verificationStatus_1", key: { role: 1, verificationStatus: 1 } });
  indexes.get("sessions")!.push({ name: "expiresAt_1", key: { expiresAt: 1 }, expireAfterSeconds: 0 }, { name: "userId_1_revokedAt_1", key: { userId: 1, revokedAt: 1 } });
  const counts: Record<string, number> = { student_registration_drafts: 1, registration_draft_sessions: 1, otp_challenges: 1 };
  const writes: string[] = [];
  const db = {
    databaseName: "driveflow_test",
    command: async () => ({ setName: "rs0", isWritablePrimary: true, logicalSessionTimeoutMinutes: 30, maxWireVersion: 21 }),
    admin: () => ({ command: async () => ({ featureCompatibilityVersion: { version: "7.0" } }) }),
    listCollections: () => ({ toArray: async () => [...indexes.keys()].map((name) => ({ name, type: "collection", options: {} })) }),
    collection: (name: string) => ({
      listIndexes: () => ({ toArray: async () => indexes.get(name) }),
      aggregate: () => ({ hasNext: async () => false }),
      countDocuments: async (filter: mongo.Document) => filter["courseSnapshot.financialTerms"] ? (revisedFinancial ? 1 : 0) : filter.$expr ? (invalidVersion && name === "otp_challenges" && JSON.stringify(filter).includes("bindingVersion") ? 1 : 0) : counts[name] ?? 0,
      createIndex: async (key: mongo.IndexDescriptionInfo["key"], options: mongo.CreateIndexesOptions) => {
        writes.push("index:" + options.name); indexes.get(name)!.push({ key, name: options.name!, unique: options.unique,
          partialFilterExpression: options.partialFilterExpression }); return options.name;
      },
      updateMany: async (filter: mongo.Document) => {
        writes.push("legacy:" + name);
        expect(JSON.stringify(filter)).not.toContain('"policyVersion":2');
        counts[name] = 0;
      },
    }),
  } as unknown as mongo.Db;
  return { db, writes, indexes };
}

describe("students-v2 migration planning", () => {
  it("keeps new indexes out of automatic startup creation", () => {
    expect(StudentProfileModel.schema.options.autoIndex).toBe(false);
    expect(OtpChallengeModel.schema.options.autoIndex).toBe(false);
    expect(StudentProfileModel.schema.indexes()).toContainEqual([{ originatingDraftId: 1 }, expect.objectContaining({ unique: true, name: "uq_student_profiles_originating_draft" })]);
  });
  it("detects missing and incompatible indexes", () => {
    expect(planStudentsV2Indexes(new Map()).missing).toEqual(STUDENTS_V2_INDEXES);
    const indexes = new Map<string, mongo.IndexDescriptionInfo[]>([["student_profiles", [{ name: "uq_student_profiles_originating_draft", key: { originatingDraftId: 1 }, unique: false }]]]);
    expect(planStudentsV2Indexes(indexes).incompatible).toEqual(["uq_student_profiles_originating_draft"]);
  });
  it("rejects invalid targets and unauthorized apply arguments", () => {
    expect(() => parseStudentsV2Arguments(["--mode", "apply", ...target])).toThrow();
    expect(() => parseStudentsV2Arguments(["--mode", "dry-run", ...target, "--session-review-file", "synthetic"])).toThrow();
    expect(() => parseStudentsV2Arguments(["--mode", "dry-run", "--database", "admin", "--confirm-database", "admin", "--replica-set", "rs0"])).toThrow();
  });
  it("does not require persistence when the feature is disabled", async () => {
    await expect(assertMobileRegistrationReady(false, undefined)).resolves.toBeUndefined();
    await expect(assertMobileRegistrationReady(true, undefined)).rejects.toThrow();
  });
  it("plans and verifies read-only without modifying legacy records", async () => {
    const f = fixture();
    expect(await runStudentsV2Migration(f.db, options)).toMatchObject({ ready: false, legacy: { drafts: 1, sessions: 1, challenges: 1 } });
    expect(await runStudentsV2Migration(f.db, { ...options, mode: "verify" })).toMatchObject({ ready: false });
    expect(f.writes).toEqual([]);
    await expect(assertMobileRegistrationReady(true, f.db)).rejects.toThrow();
  });
  it("blocks incompatible versioned OTP rows before migration writes or startup", async () => {
    const f = fixture(true);
    expect((await runStudentsV2Migration(f.db, options)).blockers).toContain("INCOMPATIBLE_POLICY_VERSION");
    expect(f.writes).toEqual([]);
    await expect(assertMobileRegistrationReady(true, f.db)).rejects.toThrow();
  });
  it("requires a backup and provisions missing indexes and legacy invalidation idempotently", async () => {
    const directory = await mkdtemp(join(tmpdir(), "students-v2-test-"));
    try {
      const file = join(directory, "synthetic");
      await writeFile(file, "synthetic backup");
      const hash = createHash("sha256").update("synthetic backup").digest("hex");
      const apply = parseStudentsV2Arguments(["--mode", "apply", ...target, "--maintenance-authorized", "yes", "--restore-verified", "yes", "--backup-file", file, "--backup-sha256", hash]);
      const revised = fixture(false, true);
      await expect(runStudentsV2Migration(revised.db, apply)).rejects.toThrow();
      expect(revised.writes).toEqual([]);
      const f = fixture();
      await expect(runStudentsV2Migration(f.db, { ...options, mode: "apply" })).rejects.toThrow();
      expect(f.writes).toEqual([]);
      expect(await runStudentsV2Migration(f.db, apply)).toMatchObject({ ready: true });
      expect(f.writes).toEqual(["index:uq_otp_operation_binding_v2", "index:uq_student_profiles_originating_draft",
        "legacy:registration_draft_sessions", "legacy:otp_challenges", "legacy:student_registration_drafts"]);
      f.writes.length = 0;
      expect(await runStudentsV2Migration(f.db, apply)).toMatchObject({ ready: true });
      expect(f.writes).toEqual([]);
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
});
