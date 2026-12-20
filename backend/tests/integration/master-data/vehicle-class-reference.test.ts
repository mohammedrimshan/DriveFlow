import "../../setup/integration-setup.js";

import mongoose, { mongo, Types } from "mongoose";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { MongoTransactionContext } from "../../../src/infrastructure/database/mongodb/mongo-transaction-context.js";
import { MongoTransactionManager } from "../../../src/infrastructure/database/mongodb/mongo-transaction-manager.js";
import { MasterDataResponseMapper } from "../../../src/modules/master-data/application/mappers/master-data-response.mapper.js";
import type { IMasterData } from "../../../src/modules/master-data/domain/entities/master-data.entity.js";
import { MasterDataModel } from "../../../src/modules/master-data/infrastructure/models/master-data.model.js";
import { MasterDataRepository } from "../../../src/modules/master-data/infrastructure/repositories/master-data.repository.js";
import { ErrorMessage, MasterDataType } from "../../../src/shared/constants/enums/index.js";
import { ValidationError } from "../../../src/shared/errors/index.js";
import { assertTestDatabase } from "../../setup/test-database.js";

const repository = new MasterDataRepository();
const transactions = new MongoTransactionManager();

beforeAll(async () => {
  assertTestDatabase();
  await MasterDataModel.init();
});

function create(code = "LMV", overrides: Partial<Omit<IMasterData, "id" | "createdAt" | "updatedAt">> = {}) {
  assertTestDatabase();
  return repository.create({ type: MasterDataType.VEHICLE_CLASS, code, name: code, description: "Synthetic reference",
    sortOrder: 0, isActive: true, ...overrides });
}

function reference(entity: IMasterData) {
  return { id: entity.id, type: entity.type, code: entity.code, name: entity.name, isActive: entity.isActive };
}

function fence(ids: readonly string[]) {
  return transactions.execute((context) => repository.fenceActiveVehicleClasses(ids, context));
}

async function raw(id: string) {
  assertTestDatabase();
  const record = await MasterDataModel.collection.findOne({ _id: new Types.ObjectId(id) });
  if (!record) throw new Error("Missing synthetic reference fixture");
  return record;
}

async function rawUpdate(id: string, update: mongo.UpdateFilter<mongo.Document>) {
  assertTestDatabase();
  await MasterDataModel.collection.updateOne({ _id: new Types.ObjectId(id) }, update);
}

describe("active vehicle class reference listing", () => {
  it("returns only active vehicle classes with the explicit reference representation", async () => {
    const active = await create();
    await create("INACTIVE", { isActive: false });
    await create("QUALIFICATION", { type: MasterDataType.QUALIFICATION });
    await rawUpdate(active.id, { $set: { referenceFence: 8, unexpected: { internal: true } } });
    const aggregate = vi.spyOn(MasterDataModel, "aggregate");
    try {
      expect(await repository.listActiveVehicleClasses()).toEqual([reference(active)]);
      expect(aggregate.mock.calls[0]?.[0]).toContainEqual({ $project: { _id: 1, code: 1, name: 1, type: 1, isActive: 1 } });
    } finally { aggregate.mockRestore(); }
  });

  it("uses deterministic sort order, name and ID tie-breaking", async () => {
    const first = await create("A", { name: "Same", sortOrder: 1 });
    const second = await create("B", { name: "Same", sortOrder: 1 });
    const earliest = await create("C", { name: "Z", sortOrder: 0 });
    const last = await create("D", { name: "Z", sortOrder: 1 });
    expect((await repository.listActiveVehicleClasses()).map((row) => row.id)).toEqual([
      earliest.id, ...[first.id, second.id].sort(), last.id,
    ]);
  });

  it("returns an empty list without active vehicle classes", async () => {
    await create("INACTIVE", { isActive: false });
    expect(await repository.listActiveVehicleClasses()).toEqual([]);
  });

  it("excludes malformed array representations of active status or category", async () => {
    const status = await create("STATUS");
    const category = await create("CATEGORY");
    await rawUpdate(status.id, { $set: { isActive: [true] } });
    await rawUpdate(category.id, { $set: { type: [MasterDataType.VEHICLE_CLASS] } });
    expect(await repository.listActiveVehicleClasses()).toEqual([]);
  });

  it("rejects malformed projected reference metadata without exposing persisted values", async () => {
    const entity = await create();
    await rawUpdate(entity.id, { $set: { code: "invalid code" } });
    await expect(repository.listActiveVehicleClasses()).rejects.toThrow(ErrorMessage.VALIDATION_FAILED);
  });
});

describe("successful authoritative reference fencing", () => {
  it("lazily initializes a missing legacy fence and preserves every business field and timestamp", async () => {
    const entity = await create();
    const before = await raw(entity.id);
    expect(before).not.toHaveProperty("referenceFence");
    expect(await fence([entity.id])).toEqual([reference(entity)]);
    expect(await raw(entity.id)).toEqual({ ...before, referenceFence: 1 });
  });

  it.each([0, 7, Number.MAX_SAFE_INTEGER - 1])("increments a stored fence of %s exactly", async (value) => {
    const entity = await create();
    await rawUpdate(entity.id, { $set: { referenceFence: value } });
    const before = await raw(entity.id);
    const update = vi.spyOn(MasterDataModel, "updateOne");
    try {
      expect(await fence([entity.id])).toEqual([reference(entity)]);
      expect(await raw(entity.id)).toEqual({ ...before, referenceFence: value + 1 });
      expect(update).toHaveBeenCalledWith({ _id: new Types.ObjectId(entity.id), type: MasterDataType.VEHICLE_CLASS,
        isActive: true, referenceFence: value }, { $inc: { referenceFence: 1 } }, expect.objectContaining({ timestamps: false }));
    } finally { update.mockRestore(); }
  });

  it("acquires writes in sorted normalized ID order and returns original requested order", async () => {
    const first = await create("FIRST");
    const second = await create("SECOND");
    const sorted = [first, second].sort((left, right) => left.id.localeCompare(right.id));
    const requested = [...sorted].reverse();
    await repository.update(requested[0]!.id, { name: "Authoritative name" });
    const current = await repository.findById(requested[0]!.id);
    if (!current) throw new Error("Missing synthetic reference fixture");
    const update = vi.spyOn(MasterDataModel, "updateOne");
    try {
      expect(await fence(requested.map((row) => row.id.toUpperCase()))).toEqual([reference(current), reference(requested[1]!)]);
      expect(update.mock.calls.map(([filter]) => filter)).toEqual(sorted.map((row) => ({
        _id: new Types.ObjectId(row.id), type: MasterDataType.VEHICLE_CLASS, isActive: true,
        referenceFence: { $exists: false },
      })));
      for (const entity of requested) expect((await raw(entity.id)).referenceFence).toBe(1);
    } finally { update.mockRestore(); }
  });
});

describe("reference input and persisted-state validation", () => {
  it.each(["invalid", "", "0123456789abcdef01234567\n", " 0123456789abcdef01234567", null, 123])("rejects malformed identifier %s", async (id) => {
    await expect(transactions.execute((context) => Reflect.apply(repository.fenceActiveVehicleClasses, repository, [[id], context]))).rejects.toThrow(ValidationError);
  });

  it("rejects duplicate normalized IDs without writing", async () => {
    const entity = await create();
    await expect(fence([entity.id, entity.id.toUpperCase()])).rejects.toThrow(ValidationError);
    expect(await raw(entity.id)).not.toHaveProperty("referenceFence");
  });

  it.each([{ ids: [] }, { ids: null }, { ids: "0123456789abcdef01234567" }, { ids: new Array<string>(1) }])("rejects invalid or empty input collections", async ({ ids }) => {
    await expect(transactions.execute((context) => Reflect.apply(repository.fenceActiveVehicleClasses, repository, [ids, context]))).rejects.toThrow(ValidationError);
  });

  it("rejects missing references", async () => {
    await expect(fence([new Types.ObjectId().toHexString()])).rejects.toThrow(ValidationError);
  });

  it("rejects inactive references", async () => {
    const entity = await create("INACTIVE", { isActive: false });
    await expect(fence([entity.id])).rejects.toThrow(ValidationError);
    expect(await raw(entity.id)).not.toHaveProperty("referenceFence");
  });

  it("rejects other categories", async () => {
    const entity = await create("QUALIFICATION", { type: MasterDataType.QUALIFICATION });
    await expect(fence([entity.id])).rejects.toThrow(ValidationError);
    expect(await raw(entity.id)).not.toHaveProperty("referenceFence");
  });

  it.each([
    { value: -1 }, { value: 0.5 }, { value: NaN }, { value: Infinity }, { value: -Infinity },
    { value: Number.MAX_SAFE_INTEGER + 1 }, { value: Number.MAX_SAFE_INTEGER }, { value: null },
    { value: "0" }, { value: [0] }, { value: { counter: 0 } },
  ])("rejects malformed or exhausted persisted fence $value without resetting it", async ({ value }) => {
    const entity = await create();
    await rawUpdate(entity.id, { $set: { referenceFence: value } });
    const before = await raw(entity.id);
    await expect(fence([entity.id])).rejects.toThrow(ErrorMessage.VALIDATION_FAILED);
    expect(await raw(entity.id)).toEqual(before);
  });

  it.each([{ code: "lowercase" }, { name: " " }, { isActive: [true] }, { type: [MasterDataType.VEHICLE_CLASS] }])("rejects malformed stored reference metadata", async (changes) => {
    const entity = await create();
    await rawUpdate(entity.id, { $set: changes });
    await expect(fence([entity.id])).rejects.toThrow(ValidationError);
    expect(await raw(entity.id)).not.toHaveProperty("referenceFence");
  });
});

describe("mandatory reference transaction context", () => {
  async function rejectContext(context: unknown, id: string) {
    await expect(Reflect.apply(repository.fenceActiveVehicleClasses, repository, [[id], context])).rejects.toThrow(ErrorMessage.INVALID_REQUEST);
  }

  it.each([{ context: undefined }, { context: null }, { context: { transactionId: "invalid" } },
    { context: Object.create(MongoTransactionContext.prototype) }])("rejects missing, incompatible and forged contexts", async ({ context }) => {
    const entity = await create();
    await rejectContext(context, entity.id);
    expect(await raw(entity.id)).not.toHaveProperty("referenceFence");
  });

  it("rejects a genuine session outside its active context scope", async () => {
    const entity = await create();
    const session = await MasterDataModel.db.startSession();
    try {
      session.startTransaction();
      await rejectContext(new MongoTransactionContext(session, MasterDataModel.db), entity.id);
    } finally { await session.endSession(); }
    expect(await raw(entity.id)).not.toHaveProperty("referenceFence");
  });

  it("rejects a forged getSession override", async () => {
    const entity = await create();
    const session = await MasterDataModel.db.startSession();
    try {
      session.startTransaction();
      const forged: unknown = Object.assign(Object.create(MongoTransactionContext.prototype), { getSession: () => session });
      await rejectContext(forged, entity.id);
    } finally { await session.endSession(); }
    expect(await raw(entity.id)).not.toHaveProperty("referenceFence");
  });

  it.each(["aborted", "ended"] as const)("rejects an %s session inside its original scope", async (state) => {
    const entity = await create();
    const session = await MasterDataModel.db.startSession();
    try {
      session.startTransaction();
      await new MongoTransactionContext(session, MasterDataModel.db).run(async (context) => {
        if (state === "aborted") await session.abortTransaction();
        else await session.endSession();
        await rejectContext(context, entity.id);
      });
    } finally { await session.endSession(); }
    expect(await raw(entity.id)).not.toHaveProperty("referenceFence");
  });

  it("rejects a context bound to a different connection", async () => {
    const entity = await create();
    const session = await MasterDataModel.db.startSession();
    const otherConnection = mongoose.createConnection();
    try {
      session.startTransaction();
      await new MongoTransactionContext(session, otherConnection).run((context) => rejectContext(context, entity.id));
    } finally {
      await session.endSession();
      await otherConnection.close();
    }
    expect(await raw(entity.id)).not.toHaveProperty("referenceFence");
  });

  it("rejects a foreign unconnected MongoDB client session", async () => {
    const entity = await create();
    const client = new mongo.MongoClient("mongodb://127.0.0.1:27017/driveflow_test");
    const session = client.startSession();
    try {
      session.startTransaction();
      await new MongoTransactionContext(session, MasterDataModel.db).run((context) => rejectContext(context, entity.id));
    } finally {
      await session.endSession();
      await client.close();
    }
    expect(await raw(entity.id)).not.toHaveProperty("referenceFence");
  });
});

describe("transaction rollback and ordinary Master Data compatibility", () => {
  it("rolls back successful fence writes when the caller aborts the transaction", async () => {
    const first = await create("FIRST");
    const second = await create("SECOND");
    await rawUpdate(second.id, { $set: { referenceFence: 4 } });
    await expect(transactions.execute(async (context) => {
      await repository.fenceActiveVehicleClasses([first.id, second.id], context);
      throw new Error("Synthetic caller rollback");
    })).rejects.toThrow("Synthetic caller rollback");
    expect(await raw(first.id)).not.toHaveProperty("referenceFence");
    expect((await raw(second.id)).referenceFence).toBe(4);
  });

  it("validates all references before any writes when one required reference is invalid", async () => {
    const first = await create("FIRST");
    const inactive = await create("INACTIVE", { isActive: false });
    const update = vi.spyOn(MasterDataModel, "updateOne");
    try {
      await expect(fence([first.id, inactive.id])).rejects.toThrow(ValidationError);
      expect(update).not.toHaveBeenCalled();
      expect(await raw(first.id)).not.toHaveProperty("referenceFence");
    } finally { update.mockRestore(); }
  });

  it("rolls back an earlier successful write when a later conditional write fails", async () => {
    const first = await create("FIRST");
    const second = await create("SECOND");
    const original = MasterDataModel.updateOne.bind(MasterDataModel);
    const update = vi.spyOn(MasterDataModel, "updateOne")
      .mockImplementationOnce(original)
      .mockImplementationOnce((_filter, changes, options) => original(MasterDataModel.where("_id").equals(new Types.ObjectId()), changes, options));
    try {
      await expect(fence([first.id, second.id])).rejects.toThrow(ErrorMessage.INVALID_REQUEST);
      expect(update).toHaveBeenCalledTimes(2);
      expect(await raw(first.id)).not.toHaveProperty("referenceFence");
      expect(await raw(second.id)).not.toHaveProperty("referenceFence");
    } finally { update.mockRestore(); }
  });

  it("preserves the fence during metadata updates, deactivation and reactivation", async () => {
    const entity = await create();
    await fence([entity.id]);
    const updated = await repository.update(entity.id, { name: "Updated name", description: "Updated description", sortOrder: 2 });
    expect(updated).toMatchObject({ name: "Updated name", description: "Updated description", sortOrder: 2 });
    expect((await raw(entity.id)).referenceFence).toBe(1);
    expect(await repository.updateStatus(entity.id, false)).toMatchObject({ isActive: false });
    expect((await raw(entity.id)).referenceFence).toBe(1);
    expect(await repository.listActiveVehicleClasses()).toEqual([]);
    expect(await repository.updateStatus(entity.id, true)).toMatchObject({ isActive: true });
    expect((await raw(entity.id)).referenceFence).toBe(1);
    expect(await repository.listActiveVehicleClasses()).toEqual([{ ...reference(entity), name: "Updated name" }]);
    await fence([entity.id]);
    expect((await raw(entity.id)).referenceFence).toBe(2);
  });

  it("excludes internal counters from default selection, mapped entities and public DTOs", async () => {
    const entity = await create();
    await fence([entity.id]);
    const model = await MasterDataModel.findById(entity.id).lean().exec();
    expect(model).not.toBeNull();
    expect(model).not.toHaveProperty("referenceFence");
    const results = [await repository.findById(entity.id), await repository.findByCode(entity.type, entity.code),
      ...(await repository.findAll({})), ...(await repository.findActiveByType(entity.type))];
    expect(results).toHaveLength(4);
    for (const result of results) {
      expect(result).toEqual(entity);
      if (!result) throw new Error("Missing synthetic reference fixture");
      expect(MasterDataResponseMapper.toResponseDTO(result)).not.toHaveProperty("referenceFence");
      expect(MasterDataResponseMapper.toOptionDTO(result)).not.toHaveProperty("referenceFence");
    }
  });

  it("keeps historical records without a fence compatible with ordinary reads and writes", async () => {
    const entity = await create();
    expect(await raw(entity.id)).not.toHaveProperty("referenceFence");
    expect(await repository.findById(entity.id)).toEqual(entity);
    await repository.update(entity.id, { name: "Legacy updated" });
    expect(await raw(entity.id)).not.toHaveProperty("referenceFence");
    expect(await fence([entity.id])).toEqual([{ ...reference(entity), name: "Legacy updated" }]);
    expect((await raw(entity.id)).referenceFence).toBe(1);
  });
});
