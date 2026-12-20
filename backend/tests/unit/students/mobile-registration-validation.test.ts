import { describe, expect, it } from "vitest";
import { startMobileRegistrationSchema, restartMobileRegistrationSchema, issueMobileOtpSchema,
  resendMobileOtpSchema, verifyMobileOtpSchema, selectRegistrationCourseSchema, registrationCourseQuerySchema } from "../../../src/modules/students/presentation/validators/mobile-registration.validator.js";

const phone = "9876543210";
const reference = { challengeId: "a".repeat(24), generation: 1, revision: 1 };
const dispatch = { revision: 1, requestId: "12345678-1234-4234-8234-123456789abc", captchaToken: "synthetic" };

describe("Revised registration request contracts", () => {
  it("normalizes mobile input and rejects legacy email fields", () => {
    expect(startMobileRegistrationSchema.parse({ phone })).toEqual({ phone: "+91" + phone });
    expect(startMobileRegistrationSchema.safeParse({ phone, email: "synthetic@example.test" }).success).toBe(false);
    expect(startMobileRegistrationSchema.safeParse({ phone: "12345" }).success).toBe(false);
  });
  it("requires a positive safe restart revision and excludes client grants", () => {
    expect(restartMobileRegistrationSchema.safeParse({ phone, revision: 1 }).success).toBe(true);
    for (const revision of [0, -1, 1.1, Number.MAX_SAFE_INTEGER + 1, "1"]) {
      expect(restartMobileRegistrationSchema.safeParse({ phone, revision }).success).toBe(false);
    }
    expect(restartMobileRegistrationSchema.safeParse({ phone, revision: 1, mobileVerified: true }).success).toBe(false);
  });
  it("requires CAPTCHA and a valid request correlation without accepting client authorization claims", () => {
    expect(issueMobileOtpSchema.safeParse(dispatch).success).toBe(true);
    expect(issueMobileOtpSchema.safeParse({ ...dispatch, captchaToken: "" }).success).toBe(false);
    expect(issueMobileOtpSchema.safeParse({ ...dispatch, requestId: "arbitrary" }).success).toBe(false);
    expect(issueMobileOtpSchema.safeParse({ ...dispatch, purpose: "FORGOT_PASSWORD", phone }).success).toBe(false);
  });
  it("restricts resend to an explicit positive challenge generation", () => {
    expect(resendMobileOtpSchema.safeParse({ ...dispatch, ...reference }).success).toBe(true);
    expect(resendMobileOtpSchema.safeParse({ ...dispatch, ...reference, generation: 0 }).success).toBe(false);
    expect(resendMobileOtpSchema.safeParse(dispatch).success).toBe(false);
  });
  it("preserves leading-zero OTPs and rejects malformed or extra values", () => {
    expect(verifyMobileOtpSchema.parse({ ...reference, otp: "012345" }).otp).toBe("012345");
    for (const otp of [123456, "12345", "1234567", "12345\n", "abcdef"]) {
      expect(verifyMobileOtpSchema.safeParse({ ...reference, otp }).success).toBe(false);
    }
    expect(verifyMobileOtpSchema.safeParse({ ...reference, otp: "012345", accountId: "b".repeat(24) }).success).toBe(false);
  });
  it("accepts only opaque Course ID and version, without price or snapshot data", () => {
    const selection = { id: "a".repeat(24), version: 1, revision: 1 };
    expect(selectRegistrationCourseSchema.safeParse(selection).success).toBe(true);
    for (const field of ["price", "amountMinor", "currency", "snapshot", "payment", "discount"]) {
      expect(selectRegistrationCourseSchema.safeParse({ ...selection, [field]: 1 }).success).toBe(false);
    }
    expect(selectRegistrationCourseSchema.safeParse({ ...selection, version: 0 }).success).toBe(false);
  });
  it("limits list queries to pagination and prevents text search and activity overrides", () => {
    expect(registrationCourseQuerySchema.parse({ page: "2", limit: "5" })).toMatchObject({ page: 2, limit: 5 });
    expect(registrationCourseQuerySchema.safeParse({ search: "price" }).success).toBe(false);
    expect(registrationCourseQuerySchema.safeParse({ isActive: "false" }).success).toBe(false);
    expect(registrationCourseQuerySchema.safeParse({ page: "0" }).success).toBe(false);
  });
});
