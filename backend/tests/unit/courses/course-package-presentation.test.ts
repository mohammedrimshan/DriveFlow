import { describe, expect, it } from "vitest";
import { coursePackageIdSchema, coursePackageListSchema, coursePackageVersionSchema, createCoursePackageSchema,
  emptyCourseQuerySchema, updateCoursePackageSchema } from "../../../src/modules/courses/presentation/validators/course-package.validator.js";

const id = "aaaaaaaaaaaaaaaaaaaaaaaa";
const valid = { code: " lmv ", name: "Class", vehicleClassIds: [id], includesTheory: false, amountMinor: 100 };
describe("Course HTTP validation", () => {
  it("accepts and normalizes a valid creation", () => {
    expect(createCoursePackageSchema.parse(valid)).toMatchObject({ code: "LMV", includesTheory: false, amountMinor: 100 });
  });
  it.each([{ code: "bad code" }, { amountMinor: 0 }, { amountMinor: "100" }, { amountMinor: 100.1 },
    { amountMinor: 10000001 }, { includesTheory: "false" }, { vehicleClassIds: [] }, { vehicleClassIds: [id, id.toUpperCase()] },
    { vehicleClassIds: ["invalid"] }, { name: "" }, { currency: "INR" }, { createdByUserId: id }, { isActive: true }])("rejects invalid creation", (changes) => {
    expect(createCoursePackageSchema.safeParse({ ...valid, ...changes }).success).toBe(false);
  });
  it("requires theory explicitly and accepts nullable description", () => {
    const { includesTheory: _theory, ...missing } = valid;
    expect(createCoursePackageSchema.safeParse(missing).success).toBe(false);
    expect(createCoursePackageSchema.safeParse({ ...valid, description: null }).success).toBe(true);
  });
  it.each([{ expectedVersion: 1 }, { expectedVersion: 0, name: "Name" }, { expectedVersion: "1", name: "Name" },
    { expectedVersion: 1, code: "NEW" }, { expectedVersion: 1, submissionFence: 1 }])("rejects invalid updates", (body) => {
    expect(updateCoursePackageSchema.safeParse(body).success).toBe(false);
  });
  it("accepts nullable description and version-only lifecycle bodies", () => {
    expect(updateCoursePackageSchema.safeParse({ expectedVersion: 1, description: null }).success).toBe(true);
    expect(coursePackageVersionSchema.safeParse({ expectedVersion: 1 }).success).toBe(true);
    expect(coursePackageVersionSchema.safeParse({ expectedVersion: 1, isActive: true }).success).toBe(false);
  });
  it.each([{ page: ["1", "2"] }, { limit: "101" }, { page: "102", limit: "100" }, { isActive: "TRUE" },
    { page: "1.5" }, { page: " 1" }, { search: "x".repeat(151) }, { unknown: "value" }])("rejects invalid queries", (query) => {
    expect(coursePackageListSchema.safeParse(query).success).toBe(false);
  });
  it("accepts exact query types and canonicalizes the ID", () => {
    expect(coursePackageListSchema.parse({ page: "1", limit: "10", isActive: "false" })).toEqual({ page: 1, limit: 10, isActive: false });
    expect(coursePackageIdSchema.parse({ id: id.toUpperCase() })).toEqual({ id });
    expect(coursePackageIdSchema.safeParse({ id: "invalid" }).success).toBe(false);
    expect(emptyCourseQuerySchema.safeParse({ extra: "value" }).success).toBe(false);
  });
});
