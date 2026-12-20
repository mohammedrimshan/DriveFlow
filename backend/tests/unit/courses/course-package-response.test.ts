import { describe, expect, it } from "vitest";
import { CoursePackageResponseMapper as Mapper } from "../../../src/modules/courses/application/mappers/course-package-response.mapper.js";
import { createCoursePackage } from "../../../src/modules/courses/domain/services/course-package-policy.js";
import { ValidationError } from "../../../src/shared/errors/index.js";

const course = createCoursePackage({ code: "CODE", name: "Name", vehicleClassIds: ["333333333333333333333333"],
  includesTheory: false, amountMinor: 100 }, "111111111111111111111111", "222222222222222222222222", new Date("2026-01-01"));

describe("Course DTO privacy", () => {
  it("includes approved admin price and audit fields without internal counters", () => {
    expect(Mapper.toAdmin(course)).toMatchObject({ amountMinor: 100, currency: "INR", createdAt: course.createdAt.toISOString() });
    expect(Mapper.toAdmin(course)).not.toHaveProperty("submissionFence");
  });
  it("serializes only explicitly allowed selectable properties even with injected private fields", () => {
    const injected = { ...course, referenceFence: 10, nested: { payment: 999 } };
    const result = JSON.parse(JSON.stringify(Mapper.toSelectable(injected)));
    expect(result).toEqual({ id: course.id, code: course.code, name: course.name, description: null,
      vehicleClassIds: course.vehicleClassIds, includesTheory: false, version: 1 });
  });
  it("allowlists pagination metadata and maps every entry defensively", () => {
    const page = { items: [course], page: 2, limit: 10, total: 11, totalPages: 2, amountMinor: 999 };
    const result = Mapper.toPage(page, Mapper.toSelectable);
    expect(Object.keys(result).sort()).toEqual(["items", "page", "limit", "total", "totalPages"].sort());
    expect(result.items[0]?.vehicleClassIds).not.toBe(course.vehicleClassIds);
    expect(result.items[0]).not.toHaveProperty("currency");
  });
  it("rejects malformed nested reference data with a sanitized error", () => {
    const malformed = { ...course, vehicleClassIds: [{ id: course.vehicleClassIds[0], amountMinor: 999 }] };
    expect(() => Reflect.apply(Mapper.toSelectable, Mapper, [malformed])).toThrow(ValidationError);
    expect(() => Reflect.apply(Mapper.toSelectable, Mapper, [{ ...course, description: { amountMinor: 999 } }])).toThrow(ValidationError);
  });
});
