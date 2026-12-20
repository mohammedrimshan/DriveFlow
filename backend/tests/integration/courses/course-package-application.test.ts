import "../../setup/integration-setup.js";
import { Types } from "mongoose";
import { beforeAll, describe, expect, it } from "vitest";
import { MongoTransactionManager } from "../../../src/infrastructure/database/mongodb/mongo-transaction-manager.js";
import { CoursePackageModel } from "../../../src/modules/courses/infrastructure/models/course-package.model.js";
import { CoursePackageRepository } from "../../../src/modules/courses/infrastructure/repositories/course-package.repository.js";
import { MasterDataModel } from "../../../src/modules/master-data/infrastructure/models/master-data.model.js";
import { MasterDataRepository } from "../../../src/modules/master-data/infrastructure/repositories/master-data.repository.js";
import { ActivateCoursePackageUseCase, CreateCoursePackageUseCase, DeactivateCoursePackageUseCase, ListCoursePackagesUseCase,
  ListSelectableCoursePackagesUseCase, UpdateCoursePackageUseCase } from "../../../src/modules/courses/application/use-cases/course-package.use-cases.js";
import { CoursePackageSnapshotService } from "../../../src/modules/courses/application/services/course-package-snapshot.service.js";
import { ErrorCode, MasterDataType } from "../../../src/shared/constants/enums/index.js";
import { assertTestDatabase } from "../../setup/test-database.js";

const repository = new CoursePackageRepository();
const references = new MasterDataRepository();
const transaction = new MongoTransactionManager();
const create = new CreateCoursePackageUseCase(repository, references, transaction);
const update = new UpdateCoursePackageUseCase(repository, references, transaction);
const activate = new ActivateCoursePackageUseCase(repository, references, transaction);
const deactivate = new DeactivateCoursePackageUseCase(repository, transaction);
const snapshot = new CoursePackageSnapshotService(repository, references);
const actor = new Types.ObjectId().toHexString();
const modifier = new Types.ObjectId().toHexString();

beforeAll(async () => {
  assertTestDatabase();
  if ((await CoursePackageModel.db.db!.listCollections({ name: "course_packages" }).toArray()).length === 0) await CoursePackageModel.createCollection();
  await CoursePackageModel.createIndexes();
  await MasterDataModel.init();
});

async function reference(code = "LMV", active = true) {
  assertTestDatabase();
  return references.create({ code, type: MasterDataType.VEHICLE_CLASS, name: code, description: null, sortOrder: 0, isActive: active });
}

function input(ids: readonly string[], code = "COURSE") {
  return { code, name: code, vehicleClassIds: ids, includesTheory: true, amountMinor: 1200000 };
}

async function rawRef(id: string) {
  assertTestDatabase();
  return MasterDataModel.collection.findOne({ _id: new Types.ObjectId(id) });
}

describe("Course application integration", () => {
  it("creates an inactive package with authoritative actor and rolls back a duplicate code reference fence", async () => {
    const ref = await reference();
    const course = await create.execute(input([ref.id], " course "), actor);
    expect(course).toMatchObject({ code: "COURSE", createdByUserId: actor, updatedByUserId: actor, isActive: false, version: 1 });
    const before = await rawRef(ref.id);
    expect(before?.referenceFence).toBe(1);
    await expect(create.execute(input([ref.id]), modifier)).rejects.toMatchObject({ errorCode: ErrorCode.DUPLICATE_RESOURCE });
    expect(await rawRef(ref.id)).toEqual(before);
  });
  it("rejects missing or inactive references without creating any packages", async () => {
    const ref = await reference();
    const inactive = await reference("INACTIVE", false);
    for (const id of [inactive.id, new Types.ObjectId().toHexString()]) {
      await expect(create.execute(input([ref.id, id]), actor)).rejects.toMatchObject({ errorCode: ErrorCode.COURSE_PACKAGE_UNAVAILABLE });
    }
    expect(await CoursePackageModel.countDocuments()).toBe(0);
    expect(await rawRef(ref.id)).not.toHaveProperty("referenceFence");
  });
  it("enforces expected version and same-value updates and preserves actor and immutable fields", async () => {
    const ref = await reference();
    const original = await create.execute(input([ref.id]), actor);
    const changed = await update.execute(original.id, { expectedVersion: 1, name: original.name }, modifier);
    expect(changed).toMatchObject({ version: 2, code: original.code, createdByUserId: actor, updatedByUserId: modifier });
    await expect(update.execute(original.id, { expectedVersion: 1, amountMinor: 500 }, actor)).rejects.toMatchObject({ errorCode: ErrorCode.COURSE_PACKAGE_VERSION_CONFLICT });
    expect((await rawRef(ref.id))?.referenceFence).toBe(1);
  });
  it("updates vehicle references and rolls back invalid reference changes", async () => {
    const first = await reference();
    const second = await reference("MC");
    const original = await create.execute(input([first.id]), actor);
    const changed = await update.execute(original.id, { expectedVersion: 1, vehicleClassIds: [second.id] }, modifier);
    expect(changed.vehicleClassIds).toEqual([second.id]);
    const before = await rawRef(second.id);
    await expect(update.execute(original.id, { expectedVersion: 2, vehicleClassIds: [second.id, new Types.ObjectId().toHexString()] }, actor)).rejects.toMatchObject({ errorCode: ErrorCode.COURSE_PACKAGE_UNAVAILABLE });
    expect(await rawRef(second.id)).toEqual(before);
    expect(await repository.findById(original.id)).toMatchObject({ version: 2, vehicleClassIds: [second.id] });
  });
  it("requires active references for activation, rejects repeated transitions and allows reactivation", async () => {
    const ref = await reference();
    const original = await create.execute(input([ref.id]), actor);
    await references.updateStatus(ref.id, false);
    await expect(activate.execute(original.id, { expectedVersion: 1 }, modifier)).rejects.toMatchObject({ errorCode: ErrorCode.COURSE_PACKAGE_UNAVAILABLE });
    await references.updateStatus(ref.id, true);
    expect(await activate.execute(original.id, { expectedVersion: 1 }, modifier)).toMatchObject({ isActive: true, version: 2 });
    await expect(activate.execute(original.id, { expectedVersion: 2 }, modifier)).rejects.toMatchObject({ errorCode: ErrorCode.COURSE_PACKAGE_VERSION_CONFLICT });
    expect(await deactivate.execute(original.id, { expectedVersion: 2 }, modifier)).toMatchObject({ isActive: false, version: 3 });
    await expect(deactivate.execute(original.id, { expectedVersion: 3 }, modifier)).rejects.toMatchObject({ errorCode: ErrorCode.COURSE_PACKAGE_VERSION_CONFLICT });
    expect(await activate.execute(original.id, { expectedVersion: 3 }, modifier)).toMatchObject({ isActive: true, version: 4 });
  });
  it("returns paginated administrative and effectively eligible price-free data", async () => {
    const ref = await reference();
    const original = await create.execute(input([ref.id], "A"), actor);
    await create.execute(input([ref.id], "B"), actor);
    await activate.execute(original.id, { expectedVersion: 1 }, modifier);
    expect(await new ListCoursePackagesUseCase(repository).execute({ limit: 1 })).toMatchObject({ total: 2, items: [{ amountMinor: 1200000 }] });
    const selectable = new ListSelectableCoursePackagesUseCase(repository, references);
    const result = await selectable.execute();
    expect(result.total).toBe(1);
    expect(result.items[0]).not.toHaveProperty("amountMinor");
    await references.updateStatus(ref.id, false);
    expect((await selectable.execute()).total).toBe(0);
  });
  it("captures authoritative snapshots and rolls back both fences when a caller fails", async () => {
    const first = await reference();
    const second = await reference("MC");
    const original = await create.execute(input([second.id, first.id]), actor);
    const active = await activate.execute(original.id, { expectedVersion: 1 }, modifier);
    const before = [await repository.findById(active.id), await rawRef(first.id), await rawRef(second.id)];
    await expect(transaction.execute(async (context) => {
      await snapshot.capture(active.id, active.version, context);
      throw new Error("Synthetic rollback");
    })).rejects.toThrow("Synthetic rollback");
    expect([await repository.findById(active.id), await rawRef(first.id), await rawRef(second.id)]).toEqual(before);
    const captured = await transaction.execute((context) => snapshot.capture(active.id, active.version, context));
    expect(captured.vehicleClasses.map(({ id }) => id)).toEqual([second.id, first.id]);
    await update.execute(active.id, { expectedVersion: active.version, amountMinor: 2000000 }, modifier);
    expect(captured.amountMinor).toBe(1200000);
    await expect(transaction.execute((context) => snapshot.capture(active.id, active.version, context))).rejects.toMatchObject({ errorCode: ErrorCode.COURSE_PACKAGE_VERSION_CONFLICT });
  });
  it("retains the caller's selection across a genuine transaction callback retry", async () => {
    const ref = await reference();
    const original = await create.execute(input([ref.id]), actor);
    const active = await activate.execute(original.id, { expectedVersion: 1 }, modifier);
    const before = await rawRef(ref.id);
    let markRead!: () => void;
    let resume!: () => void;
    const read = new Promise<void>((resolve) => { markRead = resolve; });
    const proceed = new Promise<void>((resolve) => { resume = resolve; });
    const versions: number[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Synthetic barrier timeout")), 5000); });
    const pending = transaction.execute(async (context) => {
      versions.push(active.version);
      if (versions.length === 1) {
        await repository.findById(active.id, context);
        markRead();
        await Promise.race([proceed, timeout]);
      }
      return snapshot.capture(active.id, active.version, context);
    }).then((value) => ({ value }), (error: unknown) => ({ error }));
    try {
      await Promise.race([read, timeout, pending.then(() => { throw new Error("Transaction settled before barrier"); })]);
      await update.execute(active.id, { expectedVersion: active.version, amountMinor: 2000000 }, modifier);
    } finally {
      resume();
      if (timer !== undefined) clearTimeout(timer);
      await pending;
    }
    expect(await pending).toMatchObject({ error: { errorCode: ErrorCode.COURSE_PACKAGE_VERSION_CONFLICT } });
    expect(versions.length).toBeGreaterThanOrEqual(2);
    expect(versions.every((version) => version === active.version)).toBe(true);
    expect(await rawRef(ref.id)).toEqual(before);
    expect(await repository.findById(active.id)).toMatchObject({ amountMinor: 2000000, submissionFence: 0, version: active.version + 1 });
  }, 180000);
});
