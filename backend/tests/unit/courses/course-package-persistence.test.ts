import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { COURSE_PACKAGE_CONFIG as config } from "../../../src/config/course-package.config.js";
import { createCoursePackage } from "../../../src/modules/courses/domain/services/course-package-policy.js";
import { CoursePackageMapper } from "../../../src/modules/courses/infrastructure/mappers/course-package.mapper.js";
import { CoursePackageModel } from "../../../src/modules/courses/infrastructure/models/course-package.model.js";
import { ErrorMessage } from "../../../src/shared/constants/enums/index.js";
import { ValidationError } from "../../../src/shared/errors/index.js";

const id = "a".repeat(24);
const actor = "b".repeat(24);
const vehicleIds = ["d".repeat(24), "c".repeat(24)];
const now = new Date("2026-01-01T00:00:00Z");

function course(amountMinor = 1_650_000) {
  return createCoursePackage({ code: " lmv-mc ", name: "Package", description: "Theory included",
    vehicleClassIds: vehicleIds, includesTheory: true, amountMinor }, id, actor, now);
}

function persistence() { return CoursePackageMapper.toPersistence(course()); }

describe("course package schema", () => {
  it("declares the exact collection and disables automatic collection and index creation", () => {
    expect(CoursePackageModel.collection.name).toBe("course_packages");
    expect(CoursePackageModel.schema.options).toMatchObject({ collection: "course_packages", timestamps: true,
      versionKey: false, strict: "throw", autoCreate: false, autoIndex: false });
  });

  it("declares exactly the three approved indexes and globally reserves canonical codes", () => {
    const indexes = CoursePackageModel.schema.indexes();
    expect(indexes).toHaveLength(3);
    expect(indexes).toEqual(expect.arrayContaining([
      [{ code: 1 }, expect.objectContaining({ name: "uq_course_packages_code", unique: true })],
      [{ name: 1, _id: 1 }, expect.objectContaining({ name: "idx_course_packages_name" })],
      [{ isActive: 1, name: 1, _id: 1 }, expect.objectContaining({ name: "idx_course_packages_active_name" })],
    ]));
    const unique = indexes.find(([, options]) => options.name === "uq_course_packages_code");
    expect(unique?.[1]).not.toHaveProperty("partialFilterExpression");
    expect(unique?.[1].sparse).not.toBe(true);
  });

  it("declares required fields and immutable identity, currency and creation audit fields", () => {
    for (const path of ["code", "name", "vehicleClassIds", "includesTheory", "amountMinor", "currency", "version",
      "submissionFence", "isActive", "createdByUserId", "updatedByUserId", "createdAt", "updatedAt"]) {
      expect(CoursePackageModel.schema.path(path).options.required).toBe(true);
    }
    for (const path of ["code", "currency", "createdByUserId", "createdAt"]) {
      expect(CoursePackageModel.schema.path(path).options.immutable).toBe(true);
    }
    expect(CoursePackageModel.schema.path("_id").instance).toBe("ObjectId");
  });

  it("declares approved creation defaults", () => {
    const document = new CoursePackageModel();
    expect(document).toMatchObject({ description: null, currency: config.CURRENCY, version: config.INITIAL_VERSION,
      submissionFence: config.INITIAL_SUBMISSION_FENCE, isActive: config.INITIAL_IS_ACTIVE });
  });

  it("accepts a complete valid mapped document without touching a database", async () => {
    await expect(new CoursePackageModel(persistence()).validate()).resolves.toBeUndefined();
  });

  it.each([
    { amountMinor: 0 }, { amountMinor: 100.5 }, { amountMinor: config.MAX_AMOUNT_MINOR + 1 },
    { version: 0 }, { version: 1.5 }, { submissionFence: -1 }, { submissionFence: Number.MAX_SAFE_INTEGER + 1 },
    { code: "lowercase" }, { code: "CODE\n" }, { vehicleClassIds: [] },
    { vehicleClassIds: [new Types.ObjectId(vehicleIds[0]), new Types.ObjectId(vehicleIds[0])] },
    { vehicleClassIds: Array.from({ length: 21 }, () => new Types.ObjectId()) }, { updatedAt: new Date(NaN) },
  ])("rejects invalid schema values %#", async (changes) => {
    await expect(new CoursePackageModel({ ...persistence(), ...changes }).validate()).rejects.toThrow();
  });
});

describe("strict course persistence mapping", () => {
  it("round-trips identifiers, ordered references and every approved domain field", () => {
    const entity = course();
    const stored = CoursePackageMapper.toPersistence(entity);
    expect(stored._id).toBeInstanceOf(Types.ObjectId);
    expect(stored.createdByUserId).toBeInstanceOf(Types.ObjectId);
    expect(stored.updatedByUserId).toBeInstanceOf(Types.ObjectId);
    expect(stored.vehicleClassIds.map((value) => value.toHexString())).toEqual(vehicleIds);
    expect(stored).not.toHaveProperty("id");
    expect(CoursePackageMapper.toEntity(stored)).toEqual(entity);
  });

  it.each([100, 101, 1_200_000, 1_650_000, 10_000_000])("preserves exact integer paise case %#", (amountMinor) => {
    const stored = CoursePackageMapper.toPersistence(course(amountMinor));
    expect(stored.amountMinor).toBe(amountMinor);
    expect(CoursePackageMapper.toEntity(stored).amountMinor).toBe(amountMinor);
  });

  it.each(["100", 99, 0, 100.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1, 10_000_001])(
    "rejects invalid stored monetary data case %# before coercion", (amountMinor) => {
      expect(() => Reflect.apply(CoursePackageMapper.toEntity, CoursePackageMapper, [{ ...persistence(), amountMinor }])).toThrow(ValidationError);
    });

  it.each([
    { version: 0 }, { version: 1.5 }, { version: "1" }, { version: Number.MAX_SAFE_INTEGER + 1 },
    { submissionFence: -1 }, { submissionFence: 0.5 }, { submissionFence: "0" }, { submissionFence: Number.MAX_SAFE_INTEGER + 1 },
    { currency: "USD" }, { isActive: "false" }, { createdAt: "2026-01-01" }, { updatedAt: new Date(NaN) },
    { updatedAt: new Date("2025-12-31") }, { code: "lmv-mc" }, { code: " LMV-MC " },
    { description: undefined }, { name: " Package " }, { createdByUserId: actor },
    { _id: id }, { vehicleClassIds: [new Types.ObjectId(vehicleIds[0]), new Types.ObjectId(vehicleIds[0])] },
  ])("rejects malformed persistence fields case %#", (changes) => {
    expect(() => Reflect.apply(CoursePackageMapper.toEntity, CoursePackageMapper, [{ ...persistence(), ...changes }])).toThrow(ValidationError);
  });

  it("copies arrays, timestamps and ObjectId representations independently", () => {
    const entity = course();
    const stored = CoursePackageMapper.toPersistence(entity);
    const mapped = CoursePackageMapper.toEntity(stored);
    expect(stored.createdAt).not.toBe(entity.createdAt);
    expect(mapped.createdAt).not.toBe(stored.createdAt);
    expect(mapped.updatedAt).not.toBe(stored.updatedAt);
    stored.vehicleClassIds.reverse();
    stored.createdAt.setUTCFullYear(2030);
    expect(mapped.vehicleClassIds).toEqual(vehicleIds);
    expect(mapped.createdAt).toEqual(now);
  });

  it("returns only approved selectable fields even when passed a complete priced record", () => {
    const stored = { ...persistence(), payment: { amountMinor: 777 } };
    const projected = CoursePackageMapper.toSelectable(stored);
    expect(projected).toEqual({ id, code: "LMV-MC", name: "Package", description: "Theory included",
      vehicleClassIds: vehicleIds, includesTheory: true, version: 1 });
    expect(Object.keys(projected).sort()).toEqual(["id", "code", "name", "description", "vehicleClassIds", "includesTheory", "version"].sort());
  });

  it("maps safe projections without requiring monetary or audit fields", () => {
    const { _id, code, name, description, vehicleClassIds, includesTheory, version } = persistence();
    expect(CoursePackageMapper.toSelectable({ _id, code, name, description, vehicleClassIds, includesTheory, version }))
      .toMatchObject({ id, code, vehicleClassIds: vehicleIds });
  });

  it("rejects nested selectable values with sanitized errors and no price leakage", () => {
    const malformed = { ...persistence(), vehicleClassIds: [{ _id: new Types.ObjectId(), amountMinor: 987654 }] };
    let thrown: unknown;
    try { Reflect.apply(CoursePackageMapper.toSelectable, CoursePackageMapper, [malformed]); }
    catch (error) { thrown = error; }
    expect(thrown).toBeInstanceOf(ValidationError);
    expect(thrown).toMatchObject({ message: ErrorMessage.VALIDATION_FAILED, errors: [] });
    expect(JSON.stringify(thrown)).not.toContain("987654");
  });

  it("excludes unexpected fields from administrative entity mapping as well", () => {
    const record = { ...persistence(), unexpected: { amountMinor: 99 } };
    expect(CoursePackageMapper.toEntity(record)).toEqual(course());
  });
});
