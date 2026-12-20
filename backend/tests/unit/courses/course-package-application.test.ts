import { describe, expect, it, vi } from "vitest";
import type { ICoursePackageRepository } from "../../../src/modules/courses/domain/repositories/course-package.repository.interface.js";
import type { IVehicleClassReferenceRepository } from "../../../src/modules/master-data/domain/repositories/vehicle-class-reference.repository.interface.js";
import type { ITransactionContext } from "../../../src/shared/interfaces/transaction-context.interface.js";
import type { ITransactionManager } from "../../../src/shared/interfaces/transaction-manager.interface.js";
import { createCoursePackage } from "../../../src/modules/courses/domain/services/course-package-policy.js";
import { ActivateCoursePackageUseCase, CreateCoursePackageUseCase, DeactivateCoursePackageUseCase, GetCoursePackageUseCase, ListCoursePackagesUseCase,
  ListSelectableCoursePackagesUseCase, UpdateCoursePackageUseCase } from "../../../src/modules/courses/application/use-cases/course-package.use-cases.js";
import { CoursePackageSnapshotService } from "../../../src/modules/courses/application/services/course-package-snapshot.service.js";
import { ErrorCode, MasterDataType } from "../../../src/shared/constants/enums/index.js";
import { ValidationError } from "../../../src/shared/errors/index.js";

const id = "111111111111111111111111";
const actor = "222222222222222222222222";
const referenceId = "333333333333333333333333";
const input = { code: " lmv ", name: "Course", vehicleClassIds: [referenceId], includesTheory: true, amountMinor: 100 };
const entity = createCoursePackage(input, id, actor, new Date("2026-01-01"));
const active = { ...entity, isActive: true, version: 2 };
const reference = { id: referenceId, code: "LMV", name: "Vehicle class", type: MasterDataType.VEHICLE_CLASS, isActive: true };
const context: ITransactionContext = { transactionId: "unit-test" };

function fixture() {
  const repository = {
    create: vi.fn<ICoursePackageRepository["create"]>().mockResolvedValue(entity),
    findById: vi.fn<ICoursePackageRepository["findById"]>().mockResolvedValue(entity),
    findByCode: vi.fn<ICoursePackageRepository["findByCode"]>(),
    listAdmin: vi.fn<ICoursePackageRepository["listAdmin"]>().mockResolvedValue({ items: [entity], page: 1, limit: 10, total: 1, totalPages: 1 }),
    update: vi.fn<ICoursePackageRepository["update"]>().mockResolvedValue({ ...entity, version: 2 }),
    activate: vi.fn<ICoursePackageRepository["activate"]>().mockResolvedValue(active),
    deactivate: vi.fn<ICoursePackageRepository["deactivate"]>().mockResolvedValue({ ...active, isActive: false, version: 3 }),
    listSelectable: vi.fn<ICoursePackageRepository["listSelectable"]>().mockResolvedValue({ items: [active], page: 1, limit: 10, total: 1, totalPages: 1 }),
    fenceForSubmission: vi.fn<ICoursePackageRepository["fenceForSubmission"]>().mockResolvedValue(active),
  } satisfies ICoursePackageRepository;
  const references = {
    listActiveVehicleClasses: vi.fn<IVehicleClassReferenceRepository["listActiveVehicleClasses"]>().mockResolvedValue([reference]),
    fenceActiveVehicleClasses: vi.fn<IVehicleClassReferenceRepository["fenceActiveVehicleClasses"]>().mockResolvedValue([reference]),
  } satisfies IVehicleClassReferenceRepository;
  const transactions: ITransactionManager = { execute: (operation) => operation(context) };
  return { repository, references, transactions,
    create: new CreateCoursePackageUseCase(repository, references, transactions),
    update: new UpdateCoursePackageUseCase(repository, references, transactions),
    activate: new ActivateCoursePackageUseCase(repository, references, transactions),
    deactivate: new DeactivateCoursePackageUseCase(repository, transactions),
    snapshot: new CoursePackageSnapshotService(repository, references) };
}

describe("Course application operations", () => {
  it("normalizes creation, fences references and takes the actor separately", async () => {
    const f = fixture();
    expect(await f.create.execute(input, actor)).toMatchObject({ code: "LMV", isActive: false, version: 1, createdByUserId: actor });
    expect(f.references.fenceActiveVehicleClasses).toHaveBeenCalledWith([referenceId], context);
    expect(f.repository.create).toHaveBeenCalledWith(expect.objectContaining({ code: "LMV" }), actor, expect.any(Date), context);
  });
  it.each([{ amountMinor: 0 }, { vehicleClassIds: [] }, { isActive: true }, { createdByUserId: actor }])("rejects invalid creation", async (change) => {
    const f = fixture();
    await expect(f.create.execute({ ...input, ...change }, actor)).rejects.toThrow(ValidationError);
    expect(f.repository.create).not.toHaveBeenCalled();
  });
  it("translates duplicate-key errors without exposing database details", async () => {
    const f = fixture();
    f.repository.create.mockRejectedValue({ code: 11000, message: "Synthetic private data" });
    await expect(f.create.execute(input, actor)).rejects.toMatchObject({ errorCode: ErrorCode.DUPLICATE_RESOURCE });
  });
  it("propagates unavailable references before creation", async () => {
    const f = fixture();
    f.references.fenceActiveVehicleClasses.mockRejectedValue(new ValidationError());
    await expect(f.create.execute(input, actor)).rejects.toMatchObject({ errorCode: ErrorCode.COURSE_PACKAGE_UNAVAILABLE });
    expect(f.repository.create).not.toHaveBeenCalled();
  });
  it("updates an explicitly supplied reference set in the same transaction", async () => {
    const f = fixture();
    await f.update.execute(id, { expectedVersion: 1, vehicleClassIds: [referenceId] }, actor);
    expect(f.references.fenceActiveVehicleClasses).toHaveBeenCalledWith([referenceId], context);
    expect(f.repository.update).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: 1, updatedByUserId: actor }), { vehicleClassIds: [referenceId] }, context);
  });
  it("preserves same-value updates and avoids unnecessary reference writes", async () => {
    const f = fixture();
    expect(await f.update.execute(id, { expectedVersion: 1, name: entity.name }, actor)).toMatchObject({ version: 2 });
    expect(f.references.fenceActiveVehicleClasses).not.toHaveBeenCalled();
  });
  it.each([{ expectedVersion: 1 }, { expectedVersion: 0, name: "New" }, { expectedVersion: 1, code: "NEW" },
    { expectedVersion: 1, amountMinor: 100.5 }])("rejects invalid updates", async (body) => {
    const f = fixture();
    await expect(f.update.execute(id, body, actor)).rejects.toThrow(ValidationError);
    expect(f.repository.update).not.toHaveBeenCalled();
  });
  it("rejects stale versions before writes", async () => {
    const f = fixture();
    await expect(f.update.execute(id, { expectedVersion: 2, name: "New" }, actor)).rejects.toMatchObject({ errorCode: ErrorCode.COURSE_PACKAGE_VERSION_CONFLICT });
    expect(f.repository.update).not.toHaveBeenCalled();
  });
  it("rejects a conditional update failure", async () => {
    const f = fixture();
    f.repository.update.mockResolvedValue(null);
    await expect(f.update.execute(id, { expectedVersion: 1, name: "New" }, actor)).rejects.toMatchObject({ errorCode: ErrorCode.COURSE_PACKAGE_VERSION_CONFLICT });
  });
  it("activates with reference fencing and rejects repeated activation", async () => {
    const f = fixture();
    expect(await f.activate.execute(id, { expectedVersion: 1 }, actor)).toMatchObject({ isActive: true });
    expect(f.references.fenceActiveVehicleClasses).toHaveBeenCalledWith([referenceId], context);
    f.repository.findById.mockResolvedValue(active);
    await expect(f.activate.execute(id, { expectedVersion: 2 }, actor)).rejects.toMatchObject({ errorCode: ErrorCode.COURSE_PACKAGE_VERSION_CONFLICT });
  });
  it("deactivates without reference writes and rejects repeated deactivation", async () => {
    const f = fixture();
    f.repository.findById.mockResolvedValue(active);
    expect(await f.deactivate.execute(id, { expectedVersion: 2 }, actor)).toMatchObject({ isActive: false });
    expect(f.references.fenceActiveVehicleClasses).not.toHaveBeenCalled();
    f.repository.findById.mockResolvedValue(entity);
    await expect(f.deactivate.execute(id, { expectedVersion: 1 }, actor)).rejects.toMatchObject({ errorCode: ErrorCode.COURSE_PACKAGE_VERSION_CONFLICT });
  });
  it("maps missing details to the approved error", async () => {
    const f = fixture();
    f.repository.findById.mockResolvedValue(null);
    await expect(new GetCoursePackageUseCase(f.repository).execute(id)).rejects.toMatchObject({ errorCode: ErrorCode.COURSE_PACKAGE_NOT_FOUND });
  });
  it("validates and maps administrative pagination", async () => {
    const f = fixture();
    const list = new ListCoursePackagesUseCase(f.repository);
    expect(await list.execute({ isActive: false })).toMatchObject({ total: 1, items: [{ amountMinor: 100 }] });
    await expect(list.execute({ page: 102, limit: 100 })).rejects.toThrow(ValidationError);
  });
  it("uses the active reference set and maps only selectable fields", async () => {
    const f = fixture();
    const result = await new ListSelectableCoursePackagesUseCase(f.repository, f.references).execute();
    expect(f.repository.listSelectable).toHaveBeenCalledWith([referenceId], { page: 1, limit: 10, offset: 0 });
    expect(result.items[0]).not.toHaveProperty("amountMinor");
  });
  it("captures authoritative snapshot data using the same supplied context", async () => {
    const f = fixture();
    const result = await f.snapshot.capture(id, 2, context);
    expect(result).toMatchObject({ amountMinor: 100, version: 2, vehicleClasses: [{ id: referenceId, name: reference.name }] });
    expect(f.repository.fenceForSubmission).toHaveBeenCalledWith(id, 2, context);
    expect(f.references.fenceActiveVehicleClasses).toHaveBeenCalledWith([referenceId], context);
  });
  it("never adopts a newer version when the selected fence fails", async () => {
    const f = fixture();
    f.repository.fenceForSubmission.mockResolvedValue(null);
    f.repository.findById.mockResolvedValue({ ...active, version: 3 });
    await expect(f.snapshot.capture(id, 2, context)).rejects.toMatchObject({ errorCode: ErrorCode.COURSE_PACKAGE_VERSION_CONFLICT });
    expect(f.repository.fenceForSubmission).toHaveBeenCalledTimes(1);
    expect(f.references.fenceActiveVehicleClasses).not.toHaveBeenCalled();
  });
});
