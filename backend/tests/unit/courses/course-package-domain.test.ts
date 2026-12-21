import { describe, expect, expectTypeOf, it } from "vitest";
import { COURSE_PACKAGE_CONFIG as config } from "../../../src/config/course-package.config.js";
import type {
  CreateCoursePackageInput,
  ICoursePackage,
  ICourseVehicleClassReference,
  ISelectableCoursePackage,
  UpdateCoursePackageInput,
} from "../../../src/modules/courses/domain/entities/course-package.entity.js";
import { createCoursePackageSnapshot, type ICoursePackageSnapshot } from "../../../src/modules/courses/domain/entities/course-package-snapshot.entity.js";
import type { ICoursePackageRepository } from "../../../src/modules/courses/domain/repositories/course-package.repository.interface.js";
import {
  createCoursePackage,
  incrementCourseVersion,
  incrementSubmissionFence,
  isCoursePackageEligible,
  matchesCourseVersion,
  normalizeCourseCode,
  normalizeCourseDescription,
  normalizeCourseName,
  normalizeCoursePackageId,
  normalizeCourseUpdate,
  normalizeCourseVehicleClassIds,
  validateCourseAmountMinor,
  validateCourseBoolean,
  validateCoursePackage,
  validateCoursePagination,
  validateCourseVersion,
  validateSubmissionFence,
} from "../../../src/modules/courses/domain/services/course-package-policy.js";
import { ErrorCode, ErrorMessage, HttpStatusCode, MasterDataType } from "../../../src/shared/constants/enums/index.js";
import { AppError, ValidationError } from "../../../src/shared/errors/index.js";
import type { ITransactionContext } from "../../../src/shared/interfaces/transaction-context.interface.js";

const courseId = "a".repeat(24);
const actorId = "b".repeat(24);
const firstClassId = "c".repeat(24);
const secondClassId = "d".repeat(24);
const timestamp = "2026-01-01T10:00:00.000Z";

function creationInput(): CreateCoursePackageInput {
  return {
    code: " lmv-mc ", name: " LMV and Motorcycle ", description: " Theory included ",
    vehicleClassIds: [firstClassId, secondClassId], includesTheory: true, amountMinor: 1_650_000,
  };
}

function course(): ICoursePackage {
  return createCoursePackage(creationInput(), courseId, actorId, new Date(timestamp));
}

function references(): ICourseVehicleClassReference[] {
  return [
    { id: firstClassId, code: "LMV", name: "Light Motor Vehicle", type: MasterDataType.VEHICLE_CLASS, isActive: true },
    { id: secondClassId, code: "MCWG", name: "Motorcycle With Gear", type: MasterDataType.VEHICLE_CLASS, isActive: true },
  ];
}

describe("course package creation and entity invariants", () => {
  it("centralizes the exact approved immutable policy constants", () => {
    expect(config).toEqual({
      MIN_AMOUNT_MINOR: 100, MAX_AMOUNT_MINOR: 10_000_000, CURRENCY: "INR",
      MIN_CODE_LENGTH: 1, MAX_CODE_LENGTH: 50, CODE_PATTERN: /^[A-Z0-9_-]+$/,
      MIN_NAME_LENGTH: 1, MAX_NAME_LENGTH: 150, MAX_DESCRIPTION_LENGTH: 500,
      MIN_VEHICLE_CLASS_COUNT: 1, MAX_VEHICLE_CLASS_COUNT: 20,
      INITIAL_VERSION: 1, INITIAL_SUBMISSION_FENCE: 0, INITIAL_IS_ACTIVE: false,
      DEFAULT_PAGE: 1, DEFAULT_LIMIT: 10, MAX_LIMIT: 100, MAX_OFFSET: 10_000,
    });
    expect(Object.isFrozen(config)).toBe(true);
  });

  it("creates normalized inactive packages with server-owned initial values and audit identities", () => {
    expect(course()).toEqual({
      id: courseId, code: "LMV-MC", name: "LMV and Motorcycle", description: "Theory included",
      vehicleClassIds: [firstClassId, secondClassId], includesTheory: true, amountMinor: 1_650_000,
      currency: "INR", version: 1, submissionFence: 0, isActive: false,
      createdByUserId: actorId, updatedByUserId: actorId, createdAt: new Date(timestamp), updatedAt: new Date(timestamp),
    });
  });

  it("copies caller-owned dates and class arrays during creation and entity validation", () => {
    const ids = [firstClassId];
    const now = new Date(timestamp);
    const created = createCoursePackage({ ...creationInput(), vehicleClassIds: ids }, courseId, actorId, now);
    ids.push(secondClassId);
    now.setUTCFullYear(2030);
    expect(created.vehicleClassIds).toEqual([firstClassId]);
    expect(created.createdAt.toISOString()).toBe(timestamp);
    expect(created.updatedAt.toISOString()).toBe(timestamp);
    expect(created.createdAt).not.toBe(created.updatedAt);
    const validated = validateCoursePackage(created);
    created.updatedAt.setUTCFullYear(2031);
    expect(validated.updatedAt.toISOString()).toBe(timestamp);
    expect(validated.vehicleClassIds).not.toBe(created.vehicleClassIds);
  });

  it("rejects caller-supplied server-controlled creation fields", () => {
    const attempted = { ...creationInput(), amountMinor: 100, currency: "INR", isActive: true };
    expect(() => createCoursePackage(attempted, courseId, actorId, new Date(timestamp))).toThrow(ValidationError);
  });

  it("accepts valid historical audit identities, timestamps and counter values", () => {
    const persisted = { ...course(), isActive: true, version: 4, submissionFence: 11,
      updatedByUserId: firstClassId, updatedAt: new Date("2026-01-02T10:00:00.000Z") };
    expect(validateCoursePackage(persisted)).toEqual(persisted);
  });

  it("rejects invalid identities and dates", () => {
    expect(() => createCoursePackage(creationInput(), "invalid", actorId, new Date(timestamp))).toThrow(ValidationError);
    expect(() => createCoursePackage(creationInput(), courseId, "invalid", new Date(timestamp))).toThrow(ValidationError);
    expect(() => createCoursePackage(creationInput(), courseId, actorId, new Date(NaN))).toThrow(ValidationError);
    expect(() => validateCoursePackage({ ...course(), updatedAt: new Date(NaN) })).toThrow(ValidationError);
    expect(() => validateCoursePackage({ ...course(), createdAt: new Date(NaN) })).toThrow(ValidationError);
    expect(() => validateCoursePackage({ ...course(), updatedByUserId: "invalid" })).toThrow(ValidationError);
  });

  it("rejects modification timestamps preceding creation", () => {
    expect(() => validateCoursePackage({ ...course(), updatedAt: new Date("2025-12-31T10:00:00.000Z") })).toThrow(ValidationError);
  });

  it("rejects non-INR persisted currencies at runtime", () => {
    expect(() => Reflect.apply(validateCoursePackage, undefined, [{ ...course(), currency: "USD" }])).toThrow(ValidationError);
  });

  it("enforces persisted entity counter, status, price and unique class invariants", () => {
    expect(() => validateCoursePackage({ ...course(), version: 0 })).toThrow(ValidationError);
    expect(() => validateCoursePackage({ ...course(), submissionFence: -1 })).toThrow(ValidationError);
    expect(() => validateCoursePackage({ ...course(), amountMinor: 99 })).toThrow(ValidationError);
    expect(() => validateCoursePackage({ ...course(), vehicleClassIds: [firstClassId, firstClassId] })).toThrow(ValidationError);
    expect(() => Reflect.apply(validateCoursePackage, undefined, [{ ...course(), isActive: "true" }])).toThrow(ValidationError);
  });
});

describe("course code", () => {
  it.each([
    { value: "lmv-mc", expected: "LMV-MC" },
    { value: "  Lmv_01  ", expected: "LMV_01" },
    { value: "a", expected: "A" },
    { value: "a".repeat(50), expected: "A".repeat(50) },
  ])("normalizes valid code case %#", ({ value, expected }) => {
    expect(normalizeCourseCode(value)).toBe(expected);
  });

  it.each(["", "   ", "A".repeat(51), "LMV MC", "LMV+MC", "ß", "LMV/MC", 12, null, undefined])(
    "rejects invalid code case %#", (value) => expect(() => normalizeCourseCode(value)).toThrow(ValidationError));

  it("rejects ordinary updates containing a code or any other server-controlled field", () => {
    const forbidden = { id: courseId, code: "NEW", currency: "INR", version: 2, submissionFence: 2,
      isActive: true, createdByUserId: actorId, updatedByUserId: actorId,
      createdAt: new Date(timestamp), updatedAt: new Date(timestamp) };
    for (const [key, value] of Object.entries(forbidden)) {
      const update = { name: "New name", [key]: value };
      expect(() => normalizeCourseUpdate(update)).toThrow(ValidationError);
    }
  });
});

describe("name and description", () => {
  it("trims the name and preserves meaningful internal whitespace and casing", () => {
    expect(normalizeCourseName("  LMV  and Motorcycle  ")).toBe("LMV  and Motorcycle");
  });

  it.each(["A", "x".repeat(150)])("accepts name boundaries %#", (value) => {
    expect(normalizeCourseName(value)).toBe(value);
  });

  it.each(["", " \t ", "x".repeat(151), 1, null, undefined])("rejects invalid name %#", (value) => {
    expect(() => normalizeCourseName(value)).toThrow(ValidationError);
  });

  it.each([undefined, null, "", " \t "])("normalizes absent or blank description %#", (value) => {
    expect(normalizeCourseDescription(value)).toBeNull();
  });

  it("trims descriptions and accepts the exact maximum length", () => {
    expect(normalizeCourseDescription("  Theory  ")).toBe("Theory");
    expect(normalizeCourseDescription("x".repeat(500))).toBe("x".repeat(500));
  });

  it.each(["x".repeat(501), false, 0, {}])("rejects invalid description %#", (value) => {
    expect(() => normalizeCourseDescription(value)).toThrow(ValidationError);
  });

  it("preserves omitted update fields and allows explicit description clearing", () => {
    expect(normalizeCourseUpdate({ description: " " })).toEqual({ description: null });
    expect(normalizeCourseUpdate({ name: " Updated ", amountMinor: 100, includesTheory: false }))
      .toEqual({ name: "Updated", amountMinor: 100, includesTheory: false });
    expect(normalizeCourseUpdate({})).toEqual({});
  });
});

describe("integer paise", () => {
  it.each([100, 101, 1_200_000, 1_650_000, 10_000_000])("accepts valid integer paise case %#", (value) => {
    expect(validateCourseAmountMinor(value)).toBe(value);
  });

  it.each([0, -100, 100.5, 99, 10_000_001, "1200000", NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1, null, true])(
    "rejects invalid amount with a sanitized error %#", (value) => {
      let thrown: unknown;
      try {
        validateCourseAmountMinor(value);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(AppError);
      expect(thrown).toMatchObject({
        message: ErrorMessage.VALIDATION_FAILED,
        errorCode: ErrorCode.VALIDATION_ERROR,
        statusCode: HttpStatusCode.BAD_REQUEST,
        isOperational: true,
      });
      expect(thrown).toHaveProperty("errors", []);
    });
});

describe("vehicle class identity validation", () => {
  const twenty = Array.from({ length: 20 }, (_, index) => index.toString(16).padStart(24, "0"));

  it("accepts one, multiple and twenty valid class references in input order", () => {
    expect(normalizeCourseVehicleClassIds([firstClassId])).toEqual([firstClassId]);
    expect(normalizeCourseVehicleClassIds([secondClassId.toUpperCase(), firstClassId])).toEqual([secondClassId, firstClassId]);
    expect(normalizeCourseVehicleClassIds(twenty)).toEqual(twenty);
    expect(normalizeCoursePackageId(courseId.toUpperCase())).toBe(courseId);
  });

  it.each([
    { value: [] }, { value: [...twenty, firstClassId] }, { value: ["invalid"] },
    { value: [firstClassId, firstClassId] }, { value: [firstClassId, firstClassId.toUpperCase()] },
    { value: [123] }, { value: [firstClassId + "\n"] }, { value: firstClassId },
    { value: new Array<unknown>(1) }, { value: null },
  ])("rejects invalid vehicle class array %#", ({ value }) => {
    expect(() => normalizeCourseVehicleClassIds(value)).toThrow(ValidationError);
  });

  it("returns an independent ordered array", () => {
    const ids = [secondClassId, firstClassId];
    const normalized = normalizeCourseVehicleClassIds(ids);
    ids.reverse();
    expect(normalized).toEqual([secondClassId, firstClassId]);
    expect(Object.isFrozen(normalized)).toBe(true);
  });
});

describe("explicit boolean validation", () => {
  it.each([true, false])("accepts boolean %s", (value) => expect(validateCourseBoolean(value)).toBe(value));
  it.each(["true", "false", 1, 0, undefined, null, {}])("rejects invalid boolean %#", (value) => {
    expect(() => validateCourseBoolean(value)).toThrow(ValidationError);
  });
});

describe("version and submission fence", () => {
  it("validates initial counters and increments separately", () => {
    expect(validateCourseVersion(1)).toBe(1);
    expect(validateSubmissionFence(0)).toBe(0);
    expect(incrementCourseVersion(1)).toBe(2);
    expect(incrementSubmissionFence(0)).toBe(1);
    expect(validateCourseVersion(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
    expect(validateSubmissionFence(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it.each([-1, 0.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity, "1", null])("rejects invalid counters %#", (value) => {
    expect(() => validateCourseVersion(value)).toThrow(ValidationError);
    expect(() => validateSubmissionFence(value)).toThrow(ValidationError);
  });

  it("accepts a zero fence but rejects a zero business version", () => {
    expect(validateSubmissionFence(0)).toBe(0);
    expect(() => validateCourseVersion(0)).toThrow(ValidationError);
  });

  it("rejects counter overflow", () => {
    expect(() => incrementCourseVersion(Number.MAX_SAFE_INTEGER)).toThrow(ValidationError);
    expect(() => incrementSubmissionFence(Number.MAX_SAFE_INTEGER)).toThrow(ValidationError);
  });

  it("validates expected versions without mutating the independent fence", () => {
    const original = course();
    expect(matchesCourseVersion(original.version, 1)).toBe(true);
    expect(matchesCourseVersion(original.version, 2)).toBe(false);
    expect(() => matchesCourseVersion(original.version, 0)).toThrow(ValidationError);
    expect(original.submissionFence).toBe(0);
  });
});

describe("effective eligibility", () => {
  it("excludes explicitly inactive packages", () => expect(isCoursePackageEligible(course(), references())).toBe(false));
  it("includes active packages with all active vehicle class references", () => {
    expect(isCoursePackageEligible({ ...course(), isActive: true }, references())).toBe(true);
  });
  it("excludes active packages containing an inactive reference", () => {
    const refs = references();
    refs[0] = { ...refs[0], isActive: false };
    expect(isCoursePackageEligible({ ...course(), isActive: true }, refs)).toBe(false);
  });
  it("excludes packages containing a missing reference", () => {
    expect(isCoursePackageEligible({ ...course(), isActive: true }, references().slice(1))).toBe(false);
  });
  it("excludes packages containing references of an incorrect category", () => {
    const refs = references();
    refs[0] = { ...refs[0], type: MasterDataType.QUALIFICATION };
    expect(isCoursePackageEligible({ ...course(), isActive: true }, refs)).toBe(false);
  });
  it("restores effective eligibility after reference reactivation without changing package state", () => {
    const active = { ...course(), isActive: true };
    const refs = references();
    refs[1] = { ...refs[1], isActive: false };
    expect(isCoursePackageEligible(active, refs)).toBe(false);
    refs[1] = { ...refs[1], isActive: true };
    expect(isCoursePackageEligible(active, refs)).toBe(true);
    expect(active.isActive).toBe(true);
    expect(isCoursePackageEligible({ ...active, isActive: false }, refs)).toBe(false);
  });
});

describe("pagination", () => {
  it("uses default page and limit", () => expect(validateCoursePagination()).toEqual({ page: 1, limit: 10, offset: 0 }));
  it("calculates custom pagination and accepts the maximum limit", () => {
    expect(validateCoursePagination(3, 100)).toEqual({ page: 3, limit: 100, offset: 200 });
  });
  it("accepts the exact maximum offset and rejects greater offsets", () => {
    expect(validateCoursePagination(101, 100)).toEqual({ page: 101, limit: 100, offset: 10_000 });
    expect(() => validateCoursePagination(102, 100)).toThrow(ValidationError);
  });
  it.each([0, -1, 1.5, "2", NaN, Infinity, null, Number.MAX_SAFE_INTEGER + 1])("rejects invalid page %#", (value) => {
    expect(() => validateCoursePagination(value, 10)).toThrow(ValidationError);
  });
  it.each([0, -1, 0.5, 101, "10", NaN, Infinity, null, Number.MAX_SAFE_INTEGER + 1])("rejects invalid limit %#", (value) => {
    expect(() => validateCoursePagination(1, value)).toThrow(ValidationError);
  });
  it("rejects unsafe offset arithmetic even when both inputs are safe integers", () => {
    expect(() => validateCoursePagination(Number.MAX_SAFE_INTEGER, 100)).toThrow(ValidationError);
  });
});

describe("immutable snapshot contract", () => {
  it("constructs the exact historical snapshot without internal fence or administrative audit data", () => {
    const source = { ...course(), isActive: true, version: 3, submissionFence: 7 };
    const capturedAt = new Date("2026-01-02T10:00:00.000Z");
    const snapshot = createCoursePackageSnapshot(source, references().reverse(), capturedAt);
    expect(snapshot).toEqual({
      courseId, code: "LMV-MC", name: "LMV and Motorcycle", includesTheory: true,
      vehicleClasses: [
        { id: firstClassId, code: "LMV", name: "Light Motor Vehicle" },
        { id: secondClassId, code: "MCWG", name: "Motorcycle With Gear" },
      ],
      amountMinor: 1_650_000, currency: "INR", version: 3, capturedAt,
    });
    expect(snapshot).not.toHaveProperty("submissionFence");
    expect(snapshot).not.toHaveProperty("createdByUserId");
    expect(snapshot).not.toHaveProperty("updatedByUserId");
  });

  it("copies the timestamp, reference objects and nested array independently of the live source", () => {
    const refs = references().map((reference) => ({ ...reference }));
    const source = { ...course(), isActive: true, amountMinor: 1_200_000 };
    const capturedAt = new Date(timestamp);
    const snapshot = createCoursePackageSnapshot(source, refs, capturedAt);
    source.amountMinor = 1_650_000;
    refs[0].name = "Renamed class";
    refs.reverse();
    capturedAt.setUTCFullYear(2030);
    expect(snapshot.amountMinor).toBe(1_200_000);
    expect(snapshot.vehicleClasses[0].name).toBe("Light Motor Vehicle");
    expect(snapshot.capturedAt.toISOString()).toBe(timestamp);
    expect(snapshot.capturedAt).not.toBe(capturedAt);
    expect(Object.isFrozen(snapshot.vehicleClasses)).toBe(true);
    expect(Object.isFrozen(snapshot.vehicleClasses[0])).toBe(true);
  });

  it("rejects an ineligible package or invalid capture date", () => {
    expect(() => createCoursePackageSnapshot(course(), references(), new Date(timestamp))).toThrow(ValidationError);
    expect(() => createCoursePackageSnapshot({ ...course(), isActive: true }, [], new Date(timestamp))).toThrow(ValidationError);
    expect(() => createCoursePackageSnapshot({ ...course(), isActive: true }, references(), new Date(NaN))).toThrow(ValidationError);
  });
});

describe("compile-time contract restrictions", () => {
  it("excludes server-controlled creation and ordinary update fields", () => {
    expectTypeOf<keyof CreateCoursePackageInput>().toEqualTypeOf<"code" | "name" | "description" | "vehicleClassIds" | "includesTheory" | "amountMinor" | "financialTerms">();
    expectTypeOf<keyof UpdateCoursePackageInput>().toEqualTypeOf<"name" | "description" | "vehicleClassIds" | "includesTheory" | "amountMinor" | "financialTerms">();
  });

  it("restricts selectable projections to explicitly safe fields", () => {
    expectTypeOf<keyof ISelectableCoursePackage>().toEqualTypeOf<"id" | "code" | "name" | "description" | "vehicleClassIds" | "includesTheory" | "version">();
    expectTypeOf<Awaited<ReturnType<ICoursePackageRepository["listSelectable"]>>["items"][number]>().toEqualTypeOf<ISelectableCoursePackage>();
  });

  it("requires immutable snapshot fields and readonly nested references", () => {
    expectTypeOf<ICoursePackageSnapshot>().toEqualTypeOf<Readonly<ICoursePackageSnapshot>>();
    expectTypeOf<ICoursePackageSnapshot["vehicleClasses"]>().toEqualTypeOf<readonly Readonly<{ id: string; code: string; name: string }>[]>();
    expectTypeOf<ICoursePackageSnapshot["currency"]>().toEqualTypeOf<"INR">();
    expectTypeOf<Extract<keyof ICoursePackageSnapshot, "submissionFence" | "createdByUserId" | "updatedByUserId">>().toEqualTypeOf<never>();
  });

  it("requires caller-owned contexts for coordinated mutations and exposes no delete method", () => {
    expectTypeOf<Parameters<ICoursePackageRepository["create"]>[3]>().toEqualTypeOf<ITransactionContext>();
    expectTypeOf<Parameters<ICoursePackageRepository["update"]>[2]>().toEqualTypeOf<ITransactionContext>();
    expectTypeOf<Parameters<ICoursePackageRepository["activate"]>[1]>().toEqualTypeOf<ITransactionContext>();
    expectTypeOf<Parameters<ICoursePackageRepository["deactivate"]>[1]>().toEqualTypeOf<ITransactionContext>();
    expectTypeOf<Parameters<ICoursePackageRepository["fenceForSubmission"]>[2]>().toEqualTypeOf<ITransactionContext>();
    expectTypeOf<Awaited<ReturnType<ICoursePackageRepository["fenceForSubmission"]>>>().toEqualTypeOf<ICoursePackage | null>();
    expectTypeOf<Extract<keyof ICoursePackageRepository, "delete" | "deleteById" | "remove">>().toEqualTypeOf<never>();
  });

  it("provides stable, sanitized course-specific errors", () => {
    expect(ErrorCode.COURSE_PACKAGE_NOT_FOUND).toBe("COURSE_PACKAGE_NOT_FOUND");
    expect(ErrorCode.COURSE_PACKAGE_VERSION_CONFLICT).toBe("COURSE_PACKAGE_VERSION_CONFLICT");
    expect(ErrorCode.COURSE_PACKAGE_UNAVAILABLE).toBe("COURSE_PACKAGE_UNAVAILABLE");
    expect(ErrorMessage.COURSE_PACKAGE_VERSION_CONFLICT).toBe("Course package has changed. Please select it again.");
  });
});
