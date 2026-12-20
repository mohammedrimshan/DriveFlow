import "../../setup/integration-setup.js";
import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { createApp } from "../../../src/app.js";
import { env } from "../../../src/config/env.config.js";
import { diContainer } from "../../../src/di/container.js";
import { DI_TOKENS } from "../../../src/di/tokens.js";
import { registerDependencies } from "../../../src/di/register-dependencies.js";
import { registerCourseDependencies } from "../../../src/di/modules/courses.di.js";
import { CoursePackageModel } from "../../../src/modules/courses/infrastructure/models/course-package.model.js";
import { MasterDataModel } from "../../../src/modules/master-data/infrastructure/models/master-data.model.js";
import { MasterDataRepository } from "../../../src/modules/master-data/infrastructure/repositories/master-data.repository.js";
import { UserModel } from "../../../src/modules/auth/infrastructure/models/user.model.js";
import { SessionModel } from "../../../src/modules/auth/infrastructure/models/session.model.js";
import type { ITokenService } from "../../../src/modules/auth/domain/services/token.service.interface.js";
import { AccountStatus, CookieName, ErrorCode, MasterDataType, RegistrationDraftSessionScope, UserRole, VerificationStatus } from "../../../src/shared/constants/enums/index.js";
import { assertCoursePersistenceReady } from "../../../src/infrastructure/database/migrations/courses-migration-indexes.js";
import { runCoursesMigration } from "../../../src/infrastructure/database/migrations/courses-migration-runner.js";
import { RegistrationDraftSessionModel } from "../../../src/modules/students/infrastructure/models/registration-draft-session.model.js";
import { RegistrationCredentialService } from "../../../src/modules/students/infrastructure/services/registration-credential.service.js";
import { assertTestDatabase } from "../../setup/test-database.js";

const url = env.API_PREFIX + "/courses/admin/packages";
const origin = new URL(env.CLIENT_URL).origin;
let app: Express;
let disabledApp: Express;

beforeAll(async () => {
  assertTestDatabase();
  registerDependencies();
  if (!diContainer.isRegistered(DI_TOKENS.COURSES.CONTROLLER)) registerCourseDependencies(diContainer);
  if ((await CoursePackageModel.db.db!.listCollections({ name: "course_packages" }).toArray()).length === 0) await CoursePackageModel.createCollection();
  await CoursePackageModel.createIndexes();
  await MasterDataModel.init();
  await assertCoursePersistenceReady(true, CoursePackageModel.db.db);
  app = createApp(diContainer, true);
  disabledApp = createApp(diContainer, false);
});

async function identity(role = UserRole.SUPER_ADMIN, verificationStatus = VerificationStatus.APPROVED, accountStatus = AccountStatus.ACTIVE,
  sessionState: "active" | "revoked" | "expired" = "active") {
  assertTestDatabase();
  const user = await UserModel.create({ email: randomUUID() + "@example.test", phone: null, passwordHash: "synthetic-unused-hash",
    securityVersion: 1, role, accountStatus, verificationStatus, isEmailVerified: true, isPhoneVerified: false, lastLoginAt: null });
  const tokens = diContainer.resolve<ITokenService>(DI_TOKENS.AUTH.TOKEN_SERVICE);
  const sessionId = randomUUID();
  const refresh = tokens.generateRefreshToken(user.id, sessionId);
  await SessionModel.create({ _id: sessionId, userId: user._id, securityVersion: 1, refreshTokenHash: tokens.hashRefreshToken(refresh.token),
    expiresAt: sessionState === "expired" ? new Date(0) : refresh.expiresAt, revokedAt: sessionState === "revoked" ? new Date() : null });
  return { id: user.id, cookie: CookieName.ACCESS_TOKEN + "=" + tokens.generateAccessToken(user.id, sessionId).token };
}

async function body() {
  assertTestDatabase();
  const ref = await new MasterDataRepository().create({ type: MasterDataType.VEHICLE_CLASS, code: "LMV", name: "Class", description: null, sortOrder: 0, isActive: true });
  return { code: "lmv", name: "Course", vehicleClassIds: [ref.id], includesTheory: true, amountMinor: 1200000 };
}

describe("Course administrative API", () => {
  it("exercises all six endpoints with normal authenticated Super Admin access", async () => {
    const admin = await identity();
    const input = await body();
    const created = await request(app).post(url).set("Cookie", admin.cookie).set("Origin", origin).send(input);
    expect(created.status).toBe(201);
    expect(created.headers["cache-control"]).toBe("no-store");
    expect(created.body).toMatchObject({ success: true, statusCode: 201, data: { code: "LMV", createdByUserId: admin.id, amountMinor: 1200000, version: 1, isActive: false } });
    expect(created.body.data).not.toHaveProperty("submissionFence");
    const id = created.body.data.id;
    const list = await request(app).get(url).set("Cookie", admin.cookie).query({ page: "1", limit: "10", isActive: "false" });
    expect(list.status).toBe(200);
    expect(list.body.data).toMatchObject({ total: 1, items: [created.body.data] });
    const detail = await request(app).get(url + "/" + id).set("Cookie", admin.cookie);
    expect(detail.status).toBe(200);
    expect(detail.body.data).toEqual(created.body.data);
    const updated = await request(app).patch(url + "/" + id).set("Cookie", admin.cookie).set("Origin", origin).send({ expectedVersion: 1, amountMinor: 2000000 });
    expect(updated.status).toBe(200);
    expect(updated.body.data).toMatchObject({ amountMinor: 2000000, version: 2, updatedByUserId: admin.id });
    const active = await request(app).post(url + "/" + id + "/activate").set("Cookie", admin.cookie).set("Origin", origin).send({ expectedVersion: 2 });
    expect(active.status).toBe(200);
    expect(active.body.data).toMatchObject({ isActive: true, version: 3 });
    const inactive = await request(app).post(url + "/" + id + "/deactivate").set("Cookie", admin.cookie).set("Origin", origin).send({ expectedVersion: 3 });
    expect(inactive.status).toBe(200);
    expect(inactive.body.data).toMatchObject({ isActive: false, version: 4 });
  });

  it.each([UserRole.STAFF, UserRole.STUDENT])("denies pricing access to %s", async (role) => {
    const user = await identity(role);
    const response = await request(app).get(url).set("Cookie", user.cookie);
    expect(response.status).toBe(403);
    expect(response.body.data).toBeUndefined();
    expect(response.headers["cache-control"]).toBe("no-store");
    expect((await request(app).post(url).set("Cookie", user.cookie).set("Origin", origin).send(await body())).status).toBe(403);
  });
  it("denies an unapproved Super Admin", async () => {
    const user = await identity(UserRole.SUPER_ADMIN, VerificationStatus.INCOMPLETE);
    expect((await request(app).get(url).set("Cookie", user.cookie)).status).toBe(403);
  });
  it("denies blocked Super Admin accounts", async () => {
    const user = await identity(UserRole.SUPER_ADMIN, VerificationStatus.APPROVED, AccountStatus.BLOCKED);
    expect((await request(app).get(url).set("Cookie", user.cookie)).status).toBe(403);
  });
  it.each(["revoked", "expired"] as const)("rejects %s normal sessions", async (state) => {
    const user = await identity(UserRole.SUPER_ADMIN, VerificationStatus.APPROVED, AccountStatus.ACTIVE, state);
    expect((await request(app).get(url).set("Cookie", user.cookie)).status).toBe(401);
  });
  it.each([undefined, CookieName.ACCESS_TOKEN + "=invalid"])("denies anonymous and invalid credentials", async (cookie) => {
    const query = request(app).get(url);
    if (cookie) query.set("Cookie", cookie);
    expect((await query).status).toBe(401);
  });
  it("denies a valid persisted restricted session independently of normal Auth", async () => {
    assertTestDatabase();
    const credential = new RegistrationCredentialService().generate();
    const draft = await RegistrationDraftSessionModel.create({ draftId: new Types.ObjectId(), credentialHash: credential.credentialHash,
      scope: RegistrationDraftSessionScope.SELF_REGISTRATION, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, lastUsedAt: null });
    const cookie = CookieName.REGISTRATION_DRAFT + "=" + credential.credential;
    expect((await request(app).get(url).set("Cookie", cookie)).status).toBe(401);
    expect((await request(app).post(url).set("Cookie", cookie).set("Origin", origin).send(await body())).status).toBe(401);
    expect((await RegistrationDraftSessionModel.findById(draft.id))?.revokedAt).toBeNull();
  });
  it("requires CSRF origin authorization for mutations", async () => {
    const admin = await identity();
    const response = await request(app).post(url).set("Cookie", admin.cookie).send(await body());
    expect(response.status).toBe(403);
    expect(response.body.errorCode).toBe(ErrorCode.CSRF_VALIDATION_FAILED);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect((await request(app).post(url).set("Cookie", admin.cookie).set("Origin", "https://untrusted.example.invalid").send({})).status).toBe(403);
    expect(await CoursePackageModel.countDocuments()).toBe(0);
  });
  it("rejects unexpected properties, invalid query types and malformed IDs", async () => {
    const admin = await identity();
    const input = await body();
    const response = await request(app).post(url).set("Cookie", admin.cookie).set("Origin", origin).send({ ...input, createdByUserId: admin.id });
    expect(response.status).toBe(400);
    expect((await request(app).get(url + "?page=1&page=2").set("Cookie", admin.cookie)).status).toBe(400);
    expect((await request(app).get(url + "/invalid").set("Cookie", admin.cookie)).status).toBe(400);
  });
  it("sanitizes duplicate, stale and missing package errors", async () => {
    const admin = await identity();
    const input = await body();
    const created = await request(app).post(url).set("Cookie", admin.cookie).set("Origin", origin).send(input);
    expect(created.status).toBe(201);
    const duplicate = await request(app).post(url).set("Cookie", admin.cookie).set("Origin", origin).send(input);
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.errorCode).toBe(ErrorCode.DUPLICATE_RESOURCE);
    expect(JSON.stringify(duplicate.body)).not.toContain("E11000");
    const stale = await request(app).patch(url + "/" + created.body.data.id).set("Cookie", admin.cookie).set("Origin", origin).send({ expectedVersion: 2, name: "Changed" });
    expect(stale.status).toBe(409);
    expect(stale.body.errorCode).toBe(ErrorCode.COURSE_PACKAGE_VERSION_CONFLICT);
    expect((await request(app).get(url + "/111111111111111111111111").set("Cookie", admin.cookie)).status).toBe(404);
  });
  it("keeps routes disabled and selectable and deletion endpoints unavailable", async () => {
    const admin = await identity();
    expect((await request(disabledApp).get(url).set("Cookie", admin.cookie)).status).toBe(404);
    expect((await request(disabledApp).get(env.API_PREFIX + "/health")).status).toBe(200);
    expect((await request(app).get(env.API_PREFIX + "/courses/selectable").set("Cookie", admin.cookie)).status).toBe(404);
    expect((await request(app).delete(url + "/111111111111111111111111").set("Cookie", admin.cookie).set("Origin", origin)).status).toBe(404);
  });
  it("verifies actual isolated Course indexes without provisioning or modifying records", async () => {
    assertTestDatabase();
    const db = CoursePackageModel.db.db!;
    const hello = await db.command({ hello: 1 });
    const options = { database: db.databaseName, replicaSet: String(hello.setName) };
    const collection = db.collection("course_packages");
    const before = await collection.listIndexes().toArray();
    for (const mode of ["dry-run", "verify"] as const) {
      expect(await runCoursesMigration(db, { ...options, mode })).toMatchObject({ ready: true, blockers: [], changes: { collectionCreated: false, indexesCreated: [] } });
    }
    expect(await collection.listIndexes().toArray()).toEqual(before);
    expect(await CoursePackageModel.countDocuments()).toBe(0);
    const corrupt = await collection.insertOne({ code: "UPPER\n" });
    expect(await runCoursesMigration(db, { ...options, mode: "dry-run" })).toMatchObject({ ready: false, blockers: ["INVALID_CANONICAL_CODE"] });
    expect(await collection.findOne({ _id: corrupt.insertedId })).toMatchObject({ code: "UPPER\n" });
  });
});
