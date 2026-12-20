import "../../setup/integration-setup.js";

import { Types } from "mongoose";
import { beforeAll, describe, expect, it } from "vitest";
import { MongoTransactionManager } from "../../../src/infrastructure/database/mongodb/mongo-transaction-manager.js";
import type { ICoursePackage } from "../../../src/modules/courses/domain/entities/course-package.entity.js";
import { createCoursePackageSnapshot } from "../../../src/modules/courses/domain/entities/course-package-snapshot.entity.js";
import { validateCoursePagination } from "../../../src/modules/courses/domain/services/course-package-policy.js";
import { CoursePackageModel } from "../../../src/modules/courses/infrastructure/models/course-package.model.js";
import { CoursePackageRepository } from "../../../src/modules/courses/infrastructure/repositories/course-package.repository.js";
import type { IMasterData } from "../../../src/modules/master-data/domain/entities/master-data.entity.js";
import { MasterDataModel } from "../../../src/modules/master-data/infrastructure/models/master-data.model.js";
import { MasterDataRepository } from "../../../src/modules/master-data/infrastructure/repositories/master-data.repository.js";
import { MasterDataType } from "../../../src/shared/constants/enums/index.js";
import { ValidationError } from "../../../src/shared/errors/index.js";
import type { ITransactionContext } from "../../../src/shared/interfaces/transaction-context.interface.js";
import { assertTestDatabase } from "../../setup/test-database.js";

const courses = new CoursePackageRepository();
const masterData = new MasterDataRepository();
const transactions = new MongoTransactionManager();
const creator = new Types.ObjectId().toHexString();
const firstAdmin = new Types.ObjectId().toHexString();
const secondAdmin = new Types.ObjectId().toHexString();
const createdAt = new Date("2026-01-01T10:00:00Z");
const activatedAt = new Date("2026-01-02T10:00:00Z");
const modifiedAt = new Date("2026-01-03T10:00:00Z");
const capturedAt = new Date("2026-01-04T10:00:00Z");
const barrierTimeout = 5_000;
const concurrencyTimeout = 180_000;

beforeAll(async () => {
  assertTestDatabase();
  const existing = await CoursePackageModel.db.db!.listCollections({ name: "course_packages" }, { nameOnly: true }).toArray();
  if (existing.length === 0) await CoursePackageModel.createCollection();
  await CoursePackageModel.createIndexes();
  await MasterDataModel.init();
});

function required<T>(value: T | null): T {
  if (value === null) throw new ValidationError();
  return value;
}

function gate() {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => { open = resolve; });
  return { promise, open };
}

async function bounded<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timed out waiting for ${label}`)), barrierTimeout);
    })]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}

function settle<T>(promise: Promise<T>): Promise<PromiseSettledResult<T>> {
  return promise.then<PromiseSettledResult<T>, PromiseSettledResult<T>>(
    (value) => ({ status: "fulfilled", value }), (reason: unknown) => ({ status: "rejected", reason }));
}

function fulfilled<T>(result: PromiseSettledResult<T>): T {
  if (result.status === "rejected") throw result.reason;
  return result.value;
}

function waitForGate<T>(ready: ReturnType<typeof gate>, task: Promise<PromiseSettledResult<T>>, label: string) {
  return bounded(Promise.race([ready.promise, task.then((result) => {
    if (result.status === "rejected") throw result.reason;
    throw new Error(`Operation finished before ${label}`);
  })]), label);
}

function condition(course: ICoursePackage, actor = secondAdmin, at = modifiedAt) {
  return { id: course.id, expectedVersion: course.version, updatedByUserId: actor, updatedAt: at };
}

async function vehicle(code: string): Promise<IMasterData> {
  assertTestDatabase();
  return masterData.create({ type: MasterDataType.VEHICLE_CLASS, code, name: `Class ${code}`,
    description: null, sortOrder: 0, isActive: true });
}

async function course(code: string, ids: readonly string[], active = true): Promise<ICoursePackage> {
  assertTestDatabase();
  // Fixture creation deliberately permits unavailable references for rollback tests.
  const created = await transactions.execute((context) => courses.create({ code, name: code, description: null,
    vehicleClassIds: ids, includesTheory: true, amountMinor: 1_200_000 }, creator, createdAt, context));
  return active ? required(await transactions.execute((context) => courses.activate(condition(created, firstAdmin, activatedAt), context))) : created;
}

async function fixture() {
  const first = await vehicle("FIRST");
  const second = await vehicle("SECOND");
  return { first, second, selected: await course("PACKAGE", [second.id, first.id]) };
}

async function current(id: string) { return required(await courses.findById(id)); }

async function rawReference(id: string) {
  assertTestDatabase();
  return required(await MasterDataModel.collection.findOne({ _id: new Types.ObjectId(id) }));
}

async function setReferenceFence(id: string, value: number) {
  assertTestDatabase();
  await MasterDataModel.collection.updateOne({ _id: new Types.ObjectId(id) }, { $set: { referenceFence: value } });
}

async function setCourseCounters(id: string, counters: { version?: number; submissionFence?: number }) {
  assertTestDatabase();
  await CoursePackageModel.collection.updateOne({ _id: new Types.ObjectId(id) }, { $set: counters });
}

// Test-only registration-style orchestration. The selection is fixed outside driver callbacks.
// Any reference or snapshot failure must escape the callback and abort all writes.
async function capture(selected: ICoursePackage, context: ITransactionContext, at = capturedAt) {
  const fenced = required(await courses.fenceForSubmission(selected.id, selected.version, context));
  const references = await masterData.fenceActiveVehicleClasses(fenced.vehicleClassIds, context);
  return { fenced, references, snapshot: createCoursePackageSnapshot(fenced, references, at) };
}

function submit(selected: ICoursePackage) {
  return transactions.execute((context) => capture(selected, context));
}

async function selectable(page = 1, limit = 20) {
  const references = await masterData.listActiveVehicleClasses();
  return courses.listSelectable(references.map((reference) => reference.id), validateCoursePagination(page, limit));
}

// Establish a real MongoDB snapshot before an independent operation commits. The first
// transaction then attempts its write against that snapshot, forcing a genuine conflict.
// The barrier applies only to the first callback invocation; every retry retains the selection.
async function raceFromSnapshot<T, U>(selected: ICoursePackage,
  operation: (context: ITransactionContext) => Promise<T>, competing: () => Promise<U>) {
  const ready = gate();
  const resume = gate();
  let attempts = 0;
  const pending = settle(transactions.execute(async (context) => {
    attempts++;
    if (attempts === 1) {
      expect(await courses.findById(selected.id, context)).toEqual(selected);
      ready.open();
      await bounded(resume.promise, "competing commit");
    }
    return operation(context);
  }));
  let other: U;
  try {
    await waitForGate(ready, pending, "initial transaction snapshot");
    other = await competing();
  } finally {
    resume.open();
    await pending;
  }
  return { result: await pending, other, attempts };
}

// Master Data's normal administrative mutations have no transaction-context argument.
// Observe Mongoose's real collection operation start while the submission transaction owns the
// reference write. This controls client-side ordering without assumptions about server locks.
async function raceReferenceMutation(selected: ICoursePackage, target: IMasterData,
  mutate: () => Promise<IMasterData | null>) {
  const ready = gate();
  const resume = gate();
  const dispatched = gate();
  const connection = MasterDataModel.db;
  let attempts = 0;
  let finished = false;
  let mutation: Promise<PromiseSettledResult<IMasterData | null>> | undefined;
  // The guarded database and this test's single competing findOneAndUpdate identify the operation.
  // Do not log the event or its query parameters.
  const onOperation = (event: { collectionName: string; method: string }) => {
    if (event.collectionName === "master_data" && event.method === "findOneAndUpdate") {
      dispatched.open();
    }
  };
  connection.on("operation-start", onOperation);
  const submission = settle(transactions.execute(async (context) => {
    attempts++;
    const result = await capture(selected, context);
    if (attempts === 1) {
      ready.open();
      await bounded(resume.promise, "administrative command dispatch");
    }
    return result;
  }));
  try {
    await waitForGate(ready, submission, "reference fence acquisition");
    mutation = settle(mutate()).then((result) => { finished = true; return result; });
    await waitForGate(dispatched, mutation, "Master Data mutation dispatch");
    expect(await masterData.findById(target.id)).toEqual(target);
    expect(finished).toBe(false);
  } finally {
    resume.open();
    await submission;
    if (mutation) await mutation;
    connection.off("operation-start", onOperation);
  }
  if (!mutation) throw new Error("Competing mutation did not start");
  return { ...fulfilled(await submission), changed: required(fulfilled(await mutation)), attempts };
}

describe("concurrent course business version and submission fencing", () => {
  it("allows exactly one administrator mutation for the same expected version", async () => {
    const { selected } = await fixture();
    const winner = { name: "Winner", amountMinor: 1_300_000 };
    const loser = { name: "Loser", amountMinor: 1_400_000 };
    const race = await raceFromSnapshot(selected,
      (context) => courses.update(condition(selected, secondAdmin), loser, context),
      () => transactions.execute((context) => courses.update(condition(selected, firstAdmin), winner, context)));
    expect(race.attempts).toBeGreaterThanOrEqual(2);
    expect(fulfilled(race.result)).toBeNull();
    const changed = required(race.other);
    expect(changed).toEqual({ ...selected, ...winner, version: selected.version + 1, updatedByUserId: firstAdmin, updatedAt: modifiedAt });
    expect(await current(selected.id)).toEqual(changed);
  }, concurrencyTimeout);

  it.each(["price", "deactivation"] as const)("rejects the original selection after a concurrent %s commits first", async (change) => {
    const { selected, first, second } = await fixture();
    const before = [await rawReference(first.id), await rawReference(second.id)];
    const versions: number[] = [];
    const race = await raceFromSnapshot(selected,
      (context) => { versions.push(selected.version); return capture(selected, context); },
      () => transactions.execute((context) => change === "price"
        ? courses.update(condition(selected), { amountMinor: 1_800_000 }, context)
        : courses.deactivate(condition(selected), context)));
    expect(race.attempts).toBeGreaterThanOrEqual(2);
    expect(versions).toEqual(Array.from({ length: race.attempts }, () => selected.version));
    expect(race.result).toMatchObject({ status: "rejected", reason: expect.any(ValidationError) });
    const changed = required(race.other);
    expect(changed).toEqual({ ...selected, ...(change === "price" ? { amountMinor: 1_800_000 } : { isActive: false }),
      version: selected.version + 1, updatedByUserId: secondAdmin, updatedAt: modifiedAt });
    expect(await current(selected.id)).toEqual(changed);
    expect([await rawReference(first.id), await rawReference(second.id)]).toEqual(before);
  }, concurrencyTimeout);

  it.each(["price", "deactivation"] as const)("captures the original state when submission fencing wins before %s", async (change) => {
    const { selected, first, second } = await fixture();
    const before = [await rawReference(first.id), await rawReference(second.id)];
    const race = await raceFromSnapshot(selected,
      (context) => change === "price" ? courses.update(condition(selected), { amountMinor: 2_000_000 }, context)
        : courses.deactivate(condition(selected), context),
      () => submit(selected));
    expect(race.attempts).toBeGreaterThanOrEqual(2);
    expect(race.other.fenced).toEqual({ ...selected, submissionFence: selected.submissionFence + 1 });
    expect(race.other.snapshot).toEqual(createCoursePackageSnapshot(selected, race.other.references, capturedAt));
    const changed = required(fulfilled(race.result));
    expect(changed).toEqual({ ...race.other.fenced, ...(change === "price" ? { amountMinor: 2_000_000 } : { isActive: false }),
      version: selected.version + 1, updatedByUserId: secondAdmin, updatedAt: modifiedAt });
    expect(await current(selected.id)).toEqual(changed);
    expect(race.other.snapshot.amountMinor).toBe(selected.amountMinor);
    expect(race.other.snapshot.version).toBe(selected.version);
    expect([await rawReference(first.id), await rawReference(second.id)]).toEqual(before.map((record) => ({ ...record, referenceFence: 1 })));
  }, concurrencyTimeout);

  it("retries a fence-only conflict without duplicating committed fence effects", async () => {
    const { selected, first, second } = await fixture();
    const versions: number[] = [];
    const race = await raceFromSnapshot(selected,
      (context) => { versions.push(selected.version); return capture(selected, context); }, () => submit(selected));
    expect(race.attempts).toBeGreaterThanOrEqual(2);
    expect(versions).toEqual(Array.from({ length: race.attempts }, () => selected.version));
    const retried = fulfilled(race.result);
    expect(race.other.fenced).toEqual({ ...selected, submissionFence: 1 });
    expect(retried.fenced).toEqual({ ...selected, submissionFence: 2 });
    expect(retried.snapshot).toEqual(race.other.snapshot);
    expect(await current(selected.id)).toEqual(retried.fenced);
    expect((await rawReference(first.id)).referenceFence).toBe(2);
    expect((await rawReference(second.id)).referenceFence).toBe(2);
  }, concurrencyTimeout);
});

describe("authoritative Master Data reference ordering and eligibility", () => {
  it("rolls back the course fence when a required vehicle class is deactivated first", async () => {
    const { selected, first, second } = await fixture();
    await masterData.updateStatus(second.id, false);
    const before = [await rawReference(first.id), await rawReference(second.id)];
    await expect(submit(selected)).rejects.toThrow(ValidationError);
    expect(await current(selected.id)).toEqual(selected);
    expect([await rawReference(first.id), await rawReference(second.id)]).toEqual(before);
    expect((await selectable()).items).toEqual([]);
  });

  it.each(["deactivation", "metadata"] as const)("preserves the authorized snapshot when reference fencing precedes %s", async (change) => {
    const { selected, first, second } = await fixture();
    const beforeFirst = await rawReference(first.id);
    const beforeSecond = await rawReference(second.id);
    const result = await raceReferenceMutation(selected, second, () => change === "deactivation"
      ? masterData.updateStatus(second.id, false) : masterData.update(second.id, { name: "Renamed class", description: "Changed" }));
    expect(result.fenced).toEqual({ ...selected, submissionFence: 1 });
    expect(result.snapshot.vehicleClasses).toEqual([
      { id: second.id, code: second.code, name: second.name }, { id: first.id, code: first.code, name: first.name },
    ]);
    expect(await current(selected.id)).toEqual(result.fenced);
    expect(await rawReference(first.id)).toEqual({ ...beforeFirst, referenceFence: 1 });
    expect(await rawReference(second.id)).toEqual({ ...beforeSecond, referenceFence: 1,
      ...(change === "deactivation" ? { isActive: false } : { name: "Renamed class", description: "Changed" }), updatedAt: result.changed.updatedAt });
    expect(await masterData.findById(second.id)).toEqual(result.changed);
    expect((await selectable()).items).toHaveLength(change === "deactivation" ? 0 : 1);
  }, concurrencyTimeout);

  it("captures metadata committed before fencing and preserves reference order and audit dates", async () => {
    const { selected, first, second } = await fixture();
    const changed = required(await masterData.update(second.id, { name: "Authoritative renamed class", sortOrder: 2 }));
    const before = [await rawReference(first.id), await rawReference(second.id)];
    const result = await submit(selected);
    expect(result.snapshot.vehicleClasses).toEqual([
      { id: second.id, code: second.code, name: changed.name }, { id: first.id, code: first.code, name: first.name },
    ]);
    expect([await rawReference(first.id), await rawReference(second.id)]).toEqual(before.map((record) => ({ ...record, referenceFence: 1 })));
    expect(await current(selected.id)).toEqual({ ...selected, submissionFence: 1 });
  });

  it("filters by real active reference IDs before pagination and restores only explicitly active packages", async () => {
    const first = await vehicle("FIRST");
    const second = await vehicle("SECOND");
    const affected = await course("A-AFFECTED", [first.id, second.id]);
    const unaffected = await course("B-UNAFFECTED", [first.id]);
    const another = await course("C-UNAFFECTED", [first.id]);
    const inactive = await course("D-INACTIVE", [second.id], false);
    expect((await selectable()).items.map((item) => item.id)).toEqual([affected.id, unaffected.id, another.id]);
    await masterData.updateStatus(second.id, false);
    const page = await selectable(1, 1);
    expect(page.items.map((item) => item.id)).toEqual([unaffected.id]);
    expect(page.total).toBe(2);
    expect(page.totalPages).toBe(2);
    expect((await selectable(2, 1)).items.map((item) => item.id)).toEqual([another.id]);
    expect(await current(affected.id)).toEqual(affected);
    await masterData.updateStatus(second.id, true);
    const restored = await selectable();
    expect(restored.items.map((item) => item.id)).toEqual([affected.id, unaffected.id, another.id]);
    expect(restored.total).toBe(3);
    expect(await current(inactive.id)).toEqual(inactive);
    for (const item of restored.items) {
      expect(Object.keys(item).sort()).toEqual(["id", "code", "name", "description", "vehicleClassIds", "includesTheory", "version"].sort());
    }
  });
});

describe("cross-module rollback and counter boundaries", () => {
  it("rolls back the course fence when a later required reference is missing", async () => {
    const first = await vehicle("FIRST");
    const selected = await course("MISSING", [first.id, new Types.ObjectId().toHexString()]);
    const before = await rawReference(first.id);
    await expect(submit(selected)).rejects.toThrow(ValidationError);
    expect(await current(selected.id)).toEqual(selected);
    expect(await rawReference(first.id)).toEqual(before);
  });

  it.each(["caller failure", "invalid snapshot date"] as const)("rolls back both modules after %s", async (failure) => {
    const { selected, first, second } = await fixture();
    await setReferenceFence(second.id, 4);
    const before = [await rawReference(first.id), await rawReference(second.id)];
    let fencedBeforeFailure = false;
    const result = await settle(transactions.execute(async (context) => {
      const fenced = required(await courses.fenceForSubmission(selected.id, selected.version, context));
      const references = await masterData.fenceActiveVehicleClasses(fenced.vehicleClassIds, context);
      fencedBeforeFailure = true;
      if (failure === "caller failure") {
        createCoursePackageSnapshot(fenced, references, capturedAt);
        throw new Error("Synthetic caller failure");
      }
      return createCoursePackageSnapshot(fenced, references, new Date(NaN));
    }));
    expect(fencedBeforeFailure).toBe(true);
    expect(result).toMatchObject({ status: "rejected", reason: failure === "caller failure" ? expect.any(Error) : expect.any(ValidationError) });
    expect(await current(selected.id)).toEqual(selected);
    expect([await rawReference(first.id), await rawReference(second.id)]).toEqual(before);
  });

  it("rejects business version overflow while allowing a fence at the maximum valid version", async () => {
    const { selected, first, second } = await fixture();
    await setCourseCounters(selected.id, { version: Number.MAX_SAFE_INTEGER });
    const maximum = await current(selected.id);
    const before = [await rawReference(first.id), await rawReference(second.id)];
    await expect(transactions.execute(async (context) => {
      await masterData.fenceActiveVehicleClasses(maximum.vehicleClassIds, context);
      return courses.update(condition(maximum), { amountMinor: 2_000_000 }, context);
    })).rejects.toThrow(ValidationError);
    expect(await current(selected.id)).toEqual(maximum);
    expect([await rawReference(first.id), await rawReference(second.id)]).toEqual(before);
    expect((await submit(maximum)).fenced).toEqual({ ...maximum, submissionFence: 1 });
  });

  it("rejects course submission fence overflow without any reference changes", async () => {
    const { selected, first, second } = await fixture();
    await setCourseCounters(selected.id, { submissionFence: Number.MAX_SAFE_INTEGER });
    const maximum = await current(selected.id);
    const before = [await rawReference(first.id), await rawReference(second.id)];
    await expect(submit(maximum)).rejects.toThrow(ValidationError);
    expect(await current(selected.id)).toEqual(maximum);
    expect([await rawReference(first.id), await rawReference(second.id)]).toEqual(before);
  });

  it("rejects a later reference overflow and rolls back previously successful fences", async () => {
    const { selected, first, second } = await fixture();
    await setReferenceFence(second.id, Number.MAX_SAFE_INTEGER);
    const before = [await rawReference(first.id), await rawReference(second.id)];
    let earlierWrite = false;
    await expect(transactions.execute(async (context) => {
      required(await courses.fenceForSubmission(selected.id, selected.version, context));
      await masterData.fenceActiveVehicleClasses([first.id], context);
      earlierWrite = true;
      await masterData.fenceActiveVehicleClasses([second.id], context);
    })).rejects.toThrow(ValidationError);
    expect(earlierWrite).toBe(true);
    expect(await current(selected.id)).toEqual(selected);
    expect([await rawReference(first.id), await rawReference(second.id)]).toEqual(before);
  });
});

describe("repository price privacy and snapshot integrity", () => {
  it("keeps prices and internal fields private in selectable results and copies snapshot inputs", async () => {
    const { selected, first, second } = await fixture();
    const at = new Date(capturedAt.getTime());
    const result = await transactions.execute((context) => capture(selected, context, at));
    const admin = await courses.listAdmin({}, validateCoursePagination());
    expect(admin.items).toEqual([result.fenced]);
    expect(admin.items[0]?.amountMinor).toBe(1_200_000);
    expect(result.snapshot.amountMinor).toBe(1_200_000);
    expect(result.snapshot.currency).toBe("INR");
    expect(result.snapshot.capturedAt).not.toBe(at);
    at.setUTCFullYear(2030);
    const mutableReferences = result.references.map((reference) => ({ ...reference }));
    const mutableDate = new Date(capturedAt.getTime());
    const mutableCourse = { ...result.fenced, vehicleClassIds: [...result.fenced.vehicleClassIds] };
    const independent = createCoursePackageSnapshot(mutableCourse, mutableReferences, mutableDate);
    mutableCourse.name = "Changed course source";
    mutableCourse.amountMinor = 2_000_000;
    mutableCourse.vehicleClassIds.reverse();
    mutableReferences[0]!.name = "Changed source";
    mutableReferences.reverse();
    mutableDate.setUTCFullYear(2031);
    expect(independent).toEqual(result.snapshot);
    expect(Object.isFrozen(independent.vehicleClasses)).toBe(true);
    expect(independent.vehicleClasses.every(Object.isFrozen)).toBe(true);
    expect(independent.vehicleClasses.map((reference) => reference.id)).toEqual([second.id, first.id]);
    expect(independent.capturedAt).toEqual(capturedAt);
    expect((await rawReference(first.id)).referenceFence).toBe(1);
    expect((await rawReference(second.id)).referenceFence).toBe(1);
    expect((await selectable()).items).toEqual([{ id: selected.id, code: selected.code, name: selected.name,
      description: selected.description, vehicleClassIds: selected.vehicleClassIds, includesTheory: selected.includesTheory, version: selected.version }]);
  });
});
