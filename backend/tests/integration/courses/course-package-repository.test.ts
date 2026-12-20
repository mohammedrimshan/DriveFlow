import "../../setup/integration-setup.js";

import mongoose, { mongo, Types } from "mongoose";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { MongoTransactionContext } from "../../../src/infrastructure/database/mongodb/mongo-transaction-context.js";
import { MongoTransactionManager } from "../../../src/infrastructure/database/mongodb/mongo-transaction-manager.js";
import type { CreateCoursePackageInput, ICoursePackage } from "../../../src/modules/courses/domain/entities/course-package.entity.js";
import { validateCoursePagination } from "../../../src/modules/courses/domain/services/course-package-policy.js";
import { CoursePackageModel } from "../../../src/modules/courses/infrastructure/models/course-package.model.js";
import { CoursePackageRepository } from "../../../src/modules/courses/infrastructure/repositories/course-package.repository.js";
import { ErrorMessage } from "../../../src/shared/constants/enums/index.js";
import { ValidationError } from "../../../src/shared/errors/index.js";
import { assertTestDatabase } from "../../setup/test-database.js";

const repository = new CoursePackageRepository();
const transactions = new MongoTransactionManager();
const actor = new Types.ObjectId().toHexString();
const modifier = new Types.ObjectId().toHexString();
const firstClass = new Types.ObjectId().toHexString();
const secondClass = new Types.ObjectId().toHexString();
const otherClass = new Types.ObjectId().toHexString();
const createdAt = new Date("2026-01-01T10:00:00Z");
const updatedAt = new Date("2026-01-02T10:00:00Z");

beforeAll(async () => {
  assertTestDatabase();
  const existing = await CoursePackageModel.db.db!.listCollections({ name: "course_packages" }, { nameOnly: true }).toArray();
  if (existing.length === 0) await CoursePackageModel.createCollection();
  await CoursePackageModel.createIndexes();
});

function input(code = "LMV-MC", name = "Course", vehicleClassIds: readonly string[] = [firstClass, secondClass]): CreateCoursePackageInput {
  return { code, name, description: null, vehicleClassIds, includesTheory: true, amountMinor: 1_650_000 };
}

function create(data = input()) {
  return transactions.execute((context) => repository.create(data, actor, createdAt, context));
}

function condition(course: ICoursePackage, expectedVersion = course.version) {
  return { id: course.id, expectedVersion, updatedByUserId: modifier, updatedAt };
}

async function activate(course: ICoursePackage): Promise<ICoursePackage> {
  const active = await transactions.execute((context) => repository.activate(condition(course), context));
  if (!active) throw new Error("Expected a successful test activation");
  return active;
}

async function active(data = input()) { return activate(await create(data)); }

async function rawUpdate(id: string, update: mongo.UpdateFilter<mongo.Document>): Promise<void> {
  assertTestDatabase();
  await CoursePackageModel.collection.updateOne({ _id: new Types.ObjectId(id) }, update);
}

describe("transactional course creation and lookup", () => {
  it("creates the exact initial package and preserves normalized code, ordering and audit dates", async () => {
    const result = await create(input(" lmv-mc "));
    expect(result).toEqual({ ...input(), id: result.id, currency: "INR", version: 1,
      submissionFence: 0, isActive: false, createdByUserId: actor, updatedByUserId: actor, createdAt, updatedAt: createdAt });
    expect(await repository.findById(result.id.toUpperCase())).toEqual(result);
    expect(await repository.findByCode(" lmv-mc ")).toEqual(result);
    await transactions.execute(async (context) => {
      expect(await repository.findById(result.id, context)).toEqual(result);
      expect(await repository.findByCode(result.code, context)).toEqual(result);
    });
  });

  it("returns null for absent IDs and codes and validates malformed lookup parameters", async () => {
    expect(await repository.findById(new Types.ObjectId().toHexString())).toBeNull();
    expect(await repository.findByCode("UNKNOWN")).toBeNull();
    await expect(async () => repository.findById("invalid")).rejects.toThrow(ValidationError);
    await expect(async () => repository.findByCode("invalid/code")).rejects.toThrow(ValidationError);
  });

  it.each([false, true])("enforces canonical duplicate code uniqueness when existing active status is %s", async (isActive) => {
    const first = await create(input(" lmV "));
    if (isActive) await activate(first);
    await expect(create(input("LMV"))).rejects.toMatchObject({ code: 11000 });
    expect(await CoursePackageModel.countDocuments()).toBe(1);
  });

  it("rolls back package creation when the owning transaction aborts", async () => {
    await expect(transactions.execute(async (context) => {
      await repository.create(input(), actor, createdAt, context);
      throw new Error("Synthetic creation rollback");
    })).rejects.toThrow("Synthetic creation rollback");
    expect(await repository.findByCode("LMV-MC")).toBeNull();
    expect(await CoursePackageModel.countDocuments()).toBe(0);
  });

  it("rejects malformed creation input before Mongoose can coerce it", async () => {
    await expect(transactions.execute(async (context) => {
      const result: unknown = Reflect.apply(repository.create, repository, [{ ...input(), amountMinor: "1650000" }, actor, createdAt, context]);
      return await result;
    })).rejects.toThrow(ValidationError);
    expect(await CoursePackageModel.countDocuments()).toBe(0);
  });
});

describe("administrative pagination and filtering", () => {
  it("sorts by name and ID, counts before pagination, and returns the full administrative entity", async () => {
    await create(input("Z", "Zulu"));
    const a = await create(input("A", "Alpha"));
    const b = await create(input("B", "Alpha"));
    const expected = [a, b].sort((left, right) => left.id.localeCompare(right.id));
    const first = await repository.listAdmin({}, validateCoursePagination(1, 1));
    const second = await repository.listAdmin({}, validateCoursePagination(2, 1));
    expect(first).toEqual({ items: [expected[0]], page: 1, limit: 1, total: 3, totalPages: 3 });
    expect(second.items).toEqual([expected[1]]);
    expect((await repository.listAdmin({}, validateCoursePagination(4, 1))).items).toEqual([]);
  });

  it("filters active and inactive packages before pagination and treats search metacharacters literally", async () => {
    await active(input("A", "Course .+"));
    await create(input("B", "Course Plain"));
    await active(input("C", "Another"));
    const filtered = await repository.listAdmin({ isActive: true, search: ".+" }, validateCoursePagination());
    expect(filtered.total).toBe(1);
    expect(filtered.items[0].code).toBe("A");
    expect((await repository.listAdmin({ isActive: false }, validateCoursePagination())).items.map((row) => row.code)).toEqual(["B"]);
    expect((await repository.listAdmin({ search: "  course  " }, validateCoursePagination())).total).toBe(2);
  });

  it("rejects forged pagination offsets and raw query operators", async () => {
    await expect(repository.listAdmin({}, { page: 2, limit: 10, offset: 0 })).rejects.toThrow(ValidationError);
    const invalid: unknown = Reflect.apply(repository.listAdmin, repository, [{ $where: "invalid" }, validateCoursePagination()]);
    await expect(invalid).rejects.toThrow(ValidationError);
  });
});

describe("conditional administrative mutations", () => {
  it("updates only approved fields and records the administrative audit without changing immutable fields or the fence", async () => {
    const original = await active();
    const fenced = await transactions.execute((context) => repository.fenceForSubmission(original.id, original.version, context));
    if (!fenced) throw new Error("Expected test fence");
    const changed = await transactions.execute((context) => repository.update(condition(fenced), {
      name: " Revised ", description: " ", vehicleClassIds: [secondClass], includesTheory: false, amountMinor: 1_200_000,
    }, context));
    expect(changed).toEqual({ ...fenced, name: "Revised", description: null, vehicleClassIds: [secondClass],
      includesTheory: false, amountMinor: 1_200_000, version: fenced.version + 1, updatedByUserId: modifier, updatedAt });
    expect(await repository.findById(original.id)).toEqual(changed);
  });

  it("returns null on stale updates and preserves the current record", async () => {
    const original = await create();
    const updated = await transactions.execute((context) => repository.update(condition(original), { name: "Changed" }, context));
    expect(await transactions.execute((context) => repository.update(condition(original), { amountMinor: 100 }, context))).toBeNull();
    expect(await repository.findById(original.id)).toEqual(updated);
  });

  it("rejects immutable fields, empty mutations and invalid audit timestamps", async () => {
    const original = await create();
    const attempted = { name: "Changed", code: "OTHER", submissionFence: 10 };
    await expect(transactions.execute((context) => repository.update(condition(original), attempted, context))).rejects.toThrow(ValidationError);
    await expect(transactions.execute((context) => repository.update(condition(original), {}, context))).rejects.toThrow(ValidationError);
    await expect(transactions.execute((context) => repository.update({ ...condition(original), updatedAt: new Date("2025-01-01") },
      { name: "Changed" }, context))).rejects.toThrow(ValidationError);
    expect(await repository.findById(original.id)).toEqual(original);
  });

  it("rejects version overflow for administrative mutations", async () => {
    const original = await create();
    await rawUpdate(original.id, { $set: { version: Number.MAX_SAFE_INTEGER } });
    const current = { ...original, version: Number.MAX_SAFE_INTEGER };
    await expect(transactions.execute((context) => repository.update(condition(current), { name: "Changed" }, context))).rejects.toThrow(ValidationError);
    await expect(transactions.execute((context) => repository.activate(condition(current), context))).rejects.toThrow(ValidationError);
    expect(await repository.findById(original.id)).toEqual(current);
  });

  it("conditionally activates and deactivates using the original version and opposite status", async () => {
    const original = await create();
    const activated = await activate(original);
    expect(activated).toEqual({ ...original, isActive: true, version: 2, updatedByUserId: modifier, updatedAt });
    expect(await transactions.execute((context) => repository.activate(condition(activated), context))).toBeNull();
    expect(await transactions.execute((context) => repository.deactivate(condition(original), context))).toBeNull();
    const deactivated = await transactions.execute((context) => repository.deactivate(condition(activated), context));
    expect(deactivated).toEqual({ ...activated, isActive: false, version: 3 });
    if (!deactivated) throw new Error("Expected test deactivation");
    expect(await transactions.execute((context) => repository.deactivate(condition(deactivated), context))).toBeNull();
    expect(await repository.findById(original.id)).toEqual(deactivated);
  });

  it("rolls back an administrative update with the enclosing transaction", async () => {
    const original = await create();
    await expect(transactions.execute(async (context) => {
      await repository.update(condition(original), { amountMinor: 100 }, context);
      throw new Error("Synthetic administrative rollback");
    })).rejects.toThrow("Synthetic administrative rollback");
    expect(await repository.findById(original.id)).toEqual(original);
  });
});

describe("transactional submission fence", () => {
  it("increments only the fence and preserves price, business version, timestamps and audit identities", async () => {
    const original = await active();
    const fenced = await transactions.execute((context) => repository.fenceForSubmission(original.id, original.version, context));
    expect(fenced).toEqual({ ...original, submissionFence: 1 });
    const next = await transactions.execute((context) => repository.fenceForSubmission(original.id, original.version, context));
    expect(next).toEqual({ ...original, submissionFence: 2 });
    expect(await repository.findById(original.id)).toEqual(next);
  });

  it("returns null for stale selected versions or inactive packages", async () => {
    const original = await create();
    expect(await transactions.execute((context) => repository.fenceForSubmission(original.id, original.version, context))).toBeNull();
    const activated = await activate(original);
    expect(await transactions.execute((context) => repository.fenceForSubmission(activated.id, original.version, context))).toBeNull();
    expect(await repository.findById(original.id)).toEqual(activated);
  });

  it("rejects fence overflow without changing persisted data", async () => {
    const original = await active();
    await rawUpdate(original.id, { $set: { submissionFence: Number.MAX_SAFE_INTEGER } });
    await expect(transactions.execute((context) => repository.fenceForSubmission(original.id, original.version, context))).rejects.toThrow(ValidationError);
    expect(await repository.findById(original.id)).toEqual({ ...original, submissionFence: Number.MAX_SAFE_INTEGER });
  });

  it("rolls back fence increments with a failed caller-owned transaction", async () => {
    const original = await active();
    await expect(transactions.execute(async (context) => {
      await repository.fenceForSubmission(original.id, original.version, context);
      throw new Error("Synthetic fence rollback");
    })).rejects.toThrow("Synthetic fence rollback");
    expect(await repository.findById(original.id)).toEqual(original);
  });
});

async function transactionFixture() {
  const original = await active();
  return {
    async reject(args: unknown[]) {
      const operations: [Function, unknown[]][] = [
        [repository.create, [input("OTHER"), actor, createdAt]],
        [repository.update, [condition(original), { name: "Changed" }]],
        [repository.activate, [condition(original)]],
        [repository.deactivate, [condition(original)]],
        [repository.fenceForSubmission, [original.id, original.version]],
      ];
      for (const [operation, parameters] of operations) {
        const result: unknown = Reflect.apply(operation, repository, [...parameters, ...args]);
        await expect(result).rejects.toThrow(ErrorMessage.INVALID_REQUEST);
      }
    },
    async unchanged() {
      expect(await repository.findById(original.id)).toEqual(original);
      expect(await repository.findByCode("OTHER")).toBeNull();
      expect(await CoursePackageModel.countDocuments()).toBe(1);
    },
  };
}

describe("mandatory course transaction context", () => {
  it.each([
    { label: "omitted", args: [] }, { label: "undefined", args: [undefined] }, { label: "null", args: [null] },
    { label: "incompatible", args: [{ transactionId: "invalid" }] },
    { label: "forged prototype", args: [Object.create(MongoTransactionContext.prototype)] },
  ])("rejects $label transaction contexts for every coordinated mutation", async ({ args }) => {
    const fixture = await transactionFixture();
    await fixture.reject(args);
    await fixture.unchanged();
  });

  it("rejects an otherwise valid session outside its active context scope", async () => {
    const fixture = await transactionFixture();
    const session = await CoursePackageModel.db.startSession();
    try {
      session.startTransaction();
      await fixture.reject([new MongoTransactionContext(session, CoursePackageModel.db)]);
    } finally { await session.endSession(); }
    await fixture.unchanged();
  });

  it("rejects a forged context override and a structurally imitated session", async () => {
    const fixture = await transactionFixture();
    const session = await CoursePackageModel.db.startSession();
    try {
      session.startTransaction();
      const forged: unknown = Object.assign(Object.create(MongoTransactionContext.prototype), { getSession: () => session });
      await fixture.reject([forged]);
      // Even if the scope is active, a session-shaped object is not a genuine driver session.
      const fake: MongoTransactionContext = Reflect.construct(MongoTransactionContext, [
        { inTransaction: () => true, hasEnded: false, client: CoursePackageModel.db.getClient() }, CoursePackageModel.db,
      ]);
      await fake.run((context) => fixture.reject([context]));
    } finally { await session.endSession(); }
    await fixture.unchanged();
  });

  it.each(["aborted", "ended"] as const)("rejects an %s session inside its original scope", async (state) => {
    const fixture = await transactionFixture();
    const session = await CoursePackageModel.db.startSession();
    try {
      session.startTransaction();
      await new MongoTransactionContext(session, CoursePackageModel.db).run(async (context) => {
        if (state === "aborted") await session.abortTransaction();
        else await session.endSession();
        await fixture.reject([context]);
      });
    } finally { await session.endSession(); }
    await fixture.unchanged();
  });

  it("rejects a context associated with a different connection", async () => {
    const fixture = await transactionFixture();
    const session = await CoursePackageModel.db.startSession();
    const otherConnection = mongoose.createConnection();
    try {
      session.startTransaction();
      await new MongoTransactionContext(session, otherConnection).run((context) => fixture.reject([context]));
    } finally {
      await session.endSession();
      await otherConnection.close();
    }
    await fixture.unchanged();
  });

  it("rejects a session owned by a foreign unconnected MongoDB client", async () => {
    const fixture = await transactionFixture();
    const client = new mongo.MongoClient("mongodb://127.0.0.1:27017/driveflow_test");
    const session = client.startSession();
    try {
      session.startTransaction();
      await new MongoTransactionContext(session, CoursePackageModel.db).run((context) => fixture.reject([context]));
    } finally {
      await session.endSession();
      await client.close();
    }
    await fixture.unchanged();
  });

  it("requires explicit propagation for reads within an active transaction", async () => {
    const original = await create();
    await transactions.execute(async (context) => {
      expect(await repository.findById(original.id, context)).toEqual(original);
      await expect(async () => repository.findById(original.id)).rejects.toThrow(ErrorMessage.INVALID_REQUEST);
      await expect(repository.listAdmin({}, validateCoursePagination())).rejects.toThrow(ErrorMessage.INVALID_REQUEST);
      await expect(repository.listSelectable([firstClass, secondClass], validateCoursePagination())).rejects.toThrow(ErrorMessage.INVALID_REQUEST);
    });
  });
});

describe("selectable eligibility and database price privacy", () => {
  it("filters before sorting, counting and pagination, including packages with any unavailable reference", async () => {
    await create(input("INACTIVE", "A inactive"));
    await active(input("UNAVAILABLE", "B unavailable", [firstClass, otherClass]));
    const eligible = await active(input("FIRST", "C eligible", [firstClass, secondClass]));
    await active(input("SECOND", "D eligible", [firstClass]));
    const first = await repository.listSelectable([firstClass, secondClass], validateCoursePagination(1, 1));
    expect(first).toEqual({ items: [{ id: eligible.id, code: eligible.code, name: eligible.name, description: eligible.description,
      vehicleClassIds: eligible.vehicleClassIds, includesTheory: eligible.includesTheory, version: eligible.version }],
      page: 1, limit: 1, total: 2, totalPages: 2 });
    expect((await repository.listSelectable([firstClass, secondClass], validateCoursePagination(2, 1))).items.map((item) => item.code)).toEqual(["SECOND"]);
    expect((await repository.listSelectable([], validateCoursePagination())).total).toBe(0);
    expect((await repository.listSelectable([firstClass], validateCoursePagination())).items.map((item) => item.code)).toEqual(["SECOND"]);
  });

  it("excludes missing, empty, non-array, duplicate and nested reference arrays before counting", async () => {
    const missing = await active(input("MISSING"));
    const empty = await active(input("EMPTY"));
    const scalar = await active(input("SCALAR"));
    const duplicate = await active(input("DUPLICATE"));
    const nested = await active(input("NESTED"));
    const malformedStatus = await active(input("MALFORMED-STATUS"));
    const valid = await active(input("VALID"));
    const object = new Types.ObjectId(firstClass);
    await rawUpdate(missing.id, { $unset: { vehicleClassIds: "" } });
    await rawUpdate(empty.id, { $set: { vehicleClassIds: [] } });
    await rawUpdate(scalar.id, { $set: { vehicleClassIds: object } });
    await rawUpdate(duplicate.id, { $set: { vehicleClassIds: [object, object] } });
    await rawUpdate(nested.id, { $set: { vehicleClassIds: [[object]] } });
    await rawUpdate(malformedStatus.id, { $set: { isActive: [true] } });
    const page = await repository.listSelectable([firstClass, secondClass], validateCoursePagination());
    expect(page.total).toBe(1);
    expect(page.items.map((item) => item.id)).toEqual([valid.id]);
  });

  it("uses the explicit price-free projection and excludes unexpected stored fields", async () => {
    const original = await active();
    await rawUpdate(original.id, { $set: { unexpected: { payment: { amountMinor: 999 } } } });
    const aggregate = vi.spyOn(CoursePackageModel, "aggregate");
    try {
      const result = await repository.listSelectable([firstClass, secondClass], validateCoursePagination());
      expect(result.items).toEqual([{ id: original.id, code: original.code, name: original.name,
        description: original.description, vehicleClassIds: original.vehicleClassIds, includesTheory: original.includesTheory, version: original.version }]);
      expect(aggregate).toHaveBeenCalledTimes(1);
      expect(aggregate.mock.calls[0]?.[0]).toContainEqual({ $project: { _id: 1, code: 1, name: 1,
        description: 1, vehicleClassIds: 1, includesTheory: 1, version: 1 } });
      for (const key of ["amountMinor", "currency", "submissionFence", "createdAt", "updatedAt", "createdByUserId", "updatedByUserId", "unexpected"]) {
        expect(result.items[0]).not.toHaveProperty(key);
      }
    } finally { aggregate.mockRestore(); }
  });

  it("validates the authoritative reference ID set and uses stable ID tie-breaking", async () => {
    const a = await active(input("A", "Same"));
    const b = await active(input("B", "Same"));
    await expect(repository.listSelectable([firstClass, "invalid"], validateCoursePagination())).rejects.toThrow(ValidationError);
    const result = await repository.listSelectable([secondClass, firstClass.toUpperCase()], validateCoursePagination());
    expect(result.items.map((row) => row.id)).toEqual([a.id, b.id].sort());
  });
});
