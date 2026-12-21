import "../../setup/integration-setup.js";
import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { MongoTransactionManager } from "../../../src/infrastructure/database/mongodb/mongo-transaction-manager.js";
import { FakeSmsService } from "../../../src/infrastructure/sms/fake-sms.service.js";
import { FakeEmailOtpService } from "../../../src/infrastructure/email/email.service.js";
import { NodeOtpSecurityService } from "../../../src/modules/otp/infrastructure/services/node-otp-security.service.js";
import { OtpChallengeRepository } from "../../../src/modules/otp/infrastructure/repositories/otp-challenge.repository.js";
import { OtpRateLimitRepository } from "../../../src/modules/otp/infrastructure/repositories/otp-rate-limit.repository.js";
import { OtpChallengeModel } from "../../../src/modules/otp/infrastructure/models/otp-challenge.model.js";
import { OtpRateLimitModel } from "../../../src/modules/otp/infrastructure/models/otp-rate-limit.model.js";
import { OtpIssuer } from "../../../src/modules/otp/application/services/otp-issuer.js";
import { OtpRateLimits } from "../../../src/modules/otp/application/services/otp-rate-limits.js";
import { GenerateOtpUseCase } from "../../../src/modules/otp/application/use-cases/generate-otp.use-case.js";
import { ResendOtpUseCase } from "../../../src/modules/otp/application/use-cases/resend-otp.use-case.js";
import { VerifyOtpUseCase } from "../../../src/modules/otp/application/use-cases/verify-otp.use-case.js";
import { OtpProofConsumptionService } from "../../../src/modules/otp/application/services/otp-proof-consumption.service.js";
import { StudentRegistrationDraftRepository } from "../../../src/modules/students/infrastructure/repositories/student-registration-draft.repository.js";
import { RegistrationDraftSessionRepository } from "../../../src/modules/students/infrastructure/repositories/registration-draft-session.repository.js";
import { StudentProfileRepository } from "../../../src/modules/students/infrastructure/repositories/student-profile.repository.js";
import { StudentRegistrationDraftModel } from "../../../src/modules/students/infrastructure/models/student-registration-draft.model.js";
import { RegistrationDraftSessionModel } from "../../../src/modules/students/infrastructure/models/registration-draft-session.model.js";
import { StudentProfileModel } from "../../../src/modules/students/infrastructure/models/student-profile.model.js";
import { RegistrationCredentialService } from "../../../src/modules/students/infrastructure/services/registration-credential.service.js";
import { MobileRegistrationService } from "../../../src/modules/students/application/services/mobile-registration.service.js";
import { SelfRegistrationValidation } from "../../../src/modules/students/application/services/self-registration-validation.js";
import type { ICaptchaVerificationService } from "../../../src/modules/students/domain/services/captcha-verification.service.interface.js";
import { UserRepository } from "../../../src/modules/auth/infrastructure/repositories/user.repository.js";
import { UserModel } from "../../../src/modules/auth/infrastructure/models/user.model.js";
import { BcryptPasswordService } from "../../../src/modules/auth/infrastructure/services/bcrypt-password.service.js";
import { CoursePackageRepository } from "../../../src/modules/courses/infrastructure/repositories/course-package.repository.js";
import { CoursePackageModel } from "../../../src/modules/courses/infrastructure/models/course-package.model.js";
import { validateCoursePagination } from "../../../src/modules/courses/domain/services/course-package-policy.js";
import { CoursePackageSnapshotService } from "../../../src/modules/courses/application/services/course-package-snapshot.service.js";
import { MasterDataRepository } from "../../../src/modules/master-data/infrastructure/repositories/master-data.repository.js";
import { MasterDataModel } from "../../../src/modules/master-data/infrastructure/models/master-data.model.js";
import { LocationRepository } from "../../../src/modules/master-data/infrastructure/repositories/location.repository.js";
import { LocationModel } from "../../../src/modules/master-data/infrastructure/models/location.model.js";
import { AccountStatus, AddressMode, BloodGroup, CookieName, ErrorCode, Gender, LocationType, MasterDataType, OtpStatus, RegistrationDraftSessionScope,
  RegistrationDraftStatus, RelationType, ResidenceType, UserRole, VerificationStatus } from "../../../src/shared/constants/enums/index.js";
import { assertTestDatabase } from "../../setup/test-database.js";
import { registerDependencies } from "../../../src/di/register-dependencies.js";
import { DI_TOKENS } from "../../../src/di/tokens.js";
import { diContainer } from "../../../src/di/container.js";
import { createApp } from "../../../src/app.js";
import { OTP_CONFIG } from "../../../src/config/otp.config.js";
import { env } from "../../../src/config/env.config.js";
import mongoose, { Types, mongo } from "mongoose";
import { AdmissionRepository } from "../../../src/modules/admissions/infrastructure/repositories/admission.repository.js";
import { AdmissionIdentityRepository } from "../../../src/modules/auth/infrastructure/repositories/admission-identity.repository.js";
import { AdmissionService } from "../../../src/modules/admissions/application/services/admission.service.js";
import { NotificationOutboxRepository } from "../../../src/modules/notifications/infrastructure/notification-outbox.repository.js";
import { ADMISSION_COLLECTIONS, ADMISSION_INDEXES, ADMISSION_VALIDATORS } from "../../../src/infrastructure/database/migrations/admissions-migration-indexes.js";
import { terms } from "../../fixtures/admission-terms.fixture.js";
const revisedTerms = { ...terms, motorcycle: { count: 0, durationMinutes: null }, installments: [{ completedSessions: 15, amountMinor: 700000 }] };


const ip = "127.0.0.1";
const phone = "+919876543210";
const alternate = "+919876543211";
const password = "Synthetic-password1";
const transactions = new MongoTransactionManager();

beforeAll(async () => {
  assertTestDatabase();
  await StudentRegistrationDraftModel.createIndexes();
  await RegistrationDraftSessionModel.createIndexes();
  await StudentProfileModel.createIndexes();
  await OtpChallengeModel.createIndexes();
  await OtpRateLimitModel.createIndexes();
  await MasterDataModel.init();
  await LocationModel.init();
  await CoursePackageModel.createIndexes();
  registerDependencies();
});

beforeEach(() => { const now = new Date(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(now); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

function fixture(sms = new FakeSmsService("test"), revised = false) {
  const drafts = new StudentRegistrationDraftRepository();
  const sessions = new RegistrationDraftSessionRepository();
  const profiles = new StudentProfileRepository();
  const users = new UserRepository();
  const references = new MasterDataRepository();
  const locations = new LocationRepository();
  const courses = new CoursePackageRepository(revised);
  const admissionRepository = new AdmissionRepository();
  const admission = new AdmissionService(admissionRepository, new AdmissionIdentityRepository(), profiles, new NotificationOutboxRepository(), transactions, true);
  const passwords = new BcryptPasswordService();
  const snapshots = new CoursePackageSnapshotService(courses, references);
  const otpSecurity = new NodeOtpSecurityService("ab".repeat(32));
  const challenges = new OtpChallengeRepository();
  const limits = new OtpRateLimits(new OtpRateLimitRepository(), otpSecurity);
  const issuer = new OtpIssuer(challenges, limits, otpSecurity, transactions, sms, new FakeEmailOtpService(), challenges);
  const captcha = { verify: vi.fn<ICaptchaVerificationService["verify"]>().mockResolvedValue({ verified: true }) };
  const validation = new SelfRegistrationValidation(locations, references, { isSupportedOutsideKerala: (name) => name === "Tamil Nadu" });
  const verifyUseCase = new VerifyOtpUseCase(challenges, limits, otpSecurity, transactions, challenges);
  const service = new MobileRegistrationService({ drafts, sessions, profiles, users, credentials: new RegistrationCredentialService(), transactions,
    ...(revised ? { admission } : {}), captcha, validation, passwords, courses, references, snapshots, generate: new GenerateOtpUseCase(issuer), resend: new ResendOtpUseCase(issuer),
    verify: verifyUseCase,
    proofs: new OtpProofConsumptionService(challenges, otpSecurity, challenges), challenges, otpSecurity });
  return { service, drafts, sessions, profiles, users, courses, references, passwords, captcha, sms, otpSecurity, verifyUseCase, revised, admission, admissionRepository };
}

async function issued(f: ReturnType<typeof fixture>, number = phone) {
  const started = await f.service.start(number);
  const result = await f.service.issue(started.credential, { revision: started.draft.revision, requestId: randomUUID(), captchaToken: "synthetic" }, ip);
  if (result.delivery !== "accepted") throw new Error("Synthetic delivery was not accepted");
  return { ...started, reference: { challengeId: result.challengeId, generation: result.generation } };
}
async function verified(f: ReturnType<typeof fixture>, number = phone) {
  const started = await issued(f, number);
  const otp = f.sms.sentMessages.at(-1)?.otp;
  if (!otp) throw new Error("Missing synthetic delivery");
  return f.service.verify(started.credential, { ...started.reference, revision: started.draft.revision, otp }, ip);
}
async function complete(f: ReturnType<typeof fixture>) {
  return completeVerified(f, await verified(f));
}
async function completeVerified(f: ReturnType<typeof fixture>, access: Awaited<ReturnType<typeof verified>>) {
  assertTestDatabase();
  const country = await LocationModel.create({ type: LocationType.COUNTRY, code: "IN", name: "India", parentId: null, source: "TEST", isActive: true });
  const qualification = await f.references.create({ type: MasterDataType.QUALIFICATION, code: "QUAL", name: "Qualification", description: null, sortOrder: 0, isActive: true });
  const vehicle = await f.references.create({ type: MasterDataType.VEHICLE_CLASS, code: "LMV", name: "Arbitrary pricing text", description: null, sortOrder: 0, isActive: true });
  const actor = new Types.ObjectId().toHexString();
  const created = await transactions.execute((context) => f.courses.create({ code: "INTERNAL", name: "Private course", description: "Private description",
    vehicleClassIds: [vehicle.id], includesTheory: true, amountMinor: 1200000, ...(f.revised ? { financialTerms: revisedTerms } : {}) }, actor, new Date(), context));
  const active = await transactions.execute((context) => f.courses.activate({ id: created.id, expectedVersion: created.version, updatedByUserId: actor, updatedAt: new Date() }, context));
  if (!active) throw new Error("Synthetic course activation failed");
  const details = await f.service.save(access.credential, { revision: access.draft.revision, step: "personalDetails", personalDetails: {
    firstName: "Student", middleName: null, lastName: null, relationshipType: Object.values(RelationType)[0], relatedPersonName: "Parent",
    gender: Object.values(Gender)[0], dateOfBirth: "2000-02-29", placeOfBirth: null, countryOfBirthId: country.id, qualificationId: qualification.id,
    bloodGroup: Object.values(BloodGroup)[0], landlineNumber: null, emergencyContactNumber: null, identificationMark1: null, identificationMark2: null,
  } });
  const addresses = await f.service.save(access.credential, { revision: details.revision, step: "addresses",
    presentAddress: { countryId: country.id, mode: AddressMode.MANUAL, residenceType: ResidenceType.TOWN, addressLine1: "House",
      addressLine2: null, addressLine3: null, pincode: "123456", stateName: "Tamil Nadu", districtName: "District", subDistrictName: "Subdistrict",
      localityName: "Locality", residenceDuration: { years: 1, months: 2 } }, permanent: { sameAsPresentAddress: true } });
  const selected = await f.service.select(access.credential, addresses.revision, active.id, active.version);
  return { credential: access.credential, selected, active, actor, vehicle, submit: { revision: selected.revision,
    password, passwordConfirmation: password, captchaToken: "synthetic" } };
}

async function provisionAdmissionTestCollections() {
  assertTestDatabase();
  const db = mongoose.connection.db!;
  const names = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((item) => item.name));
  for (const name of ADMISSION_COLLECTIONS) if (!names.has(name)) await db.createCollection(name, { validator: ADMISSION_VALIDATORS[name], validationAction: "error", validationLevel: "strict" });
  for (const index of ADMISSION_INDEXES) await db.collection(index.collection).createIndex(index.key, { name: index.name, ...(index.unique ? { unique: true } : {}) });
}

describe("Mobile registration integration", () => {
  it("initializes revised admission and private financial snapshot atomically on final submission", async () => {
    await provisionAdmissionTestCollections();
    const f = fixture(new FakeSmsService("test"), true);
    const ready = await complete(f);
    expect(await f.service.submit(ready.credential, ready.submit, ip)).toEqual({ activated: true, loginRequired: true });
    const user = await f.users.findByVerifiedStudentPhone(phone);
    if (!user) throw new Error("Missing synthetic Student");
    expect(user).toMatchObject({ role: UserRole.STUDENT, verificationStatus: VerificationStatus.PENDING, accountStatus: AccountStatus.ACTIVE });
    const profile = await StudentProfileModel.findOne({ userId: user.id }).select("+courseSnapshot +payment").lean();
    expect(profile).toMatchObject({ courseSnapshot: { amountMinor: 1200000, financialTerms: revisedTerms }, payment: { status: "UNPAID" } });
    expect(await f.admissionRepository.findByUser(user.id)).toMatchObject({ studentId: profile?._id.toHexString(), userId: user.id, totalMinor: 1200000, terms: revisedTerms, paidMinor: 0 });
  }, 30000);

  it("rolls back revised registration when admission initialization fails after insertion", async () => {
    await provisionAdmissionTestCollections();
    const f = fixture(new FakeSmsService("test"), true);
    const ready = await complete(f);
    const initialize = f.admission.initialize.bind(f.admission);
    vi.spyOn(f.admission, "initialize").mockImplementationOnce(async (...args) => {
      await initialize(...args);
      throw new Error("Synthetic admission failure");
    });
    await expect(f.service.submit(ready.credential, ready.submit, ip)).rejects.toThrow();
    expect(await f.users.findByVerifiedStudentPhone(phone)).toBeNull();
    expect(await StudentProfileModel.countDocuments({ originatingDraftId: ready.selected.id })).toBe(0);
    expect(await mongoose.connection.db!.collection("admissions").countDocuments()).toBe(0);
  }, 30000);

  it("normalizes the phone, isolates the legacy repository and rejects unverified Course access", async () => {
    const f = fixture();
    const start = await f.service.start("9876543210");
    expect(start.draft.mobileVerified).toBe(false);
    expect(await f.drafts.findById(start.draft.id)).toBeNull();
    expect((await f.drafts.findMobileById(start.draft.id))?.proposedPhone).toBe(phone);
    await expect(f.service.listCourses(start.credential)).rejects.toThrow();
    await expect(f.service.start("invalid")).rejects.toThrow();
  });
  it("rejects CAPTCHA before dispatch", async () => {
    const f = fixture();
    const start = await f.service.start(phone);
    f.captcha.verify.mockResolvedValueOnce({ verified: false, reason: "invalid" });
    await expect(f.service.issue(start.credential, { revision: 1, requestId: randomUUID(), captchaToken: "invalid" }, ip)).rejects.toThrow();
    expect(f.sms.sentMessages).toHaveLength(0);
  });
  it("accepts leading-zero OTPs, rejects wrong OTPs and rotates credentials", async () => {
    const f = fixture();
    vi.spyOn(f.otpSecurity, "generateOtp").mockReturnValueOnce("012345");
    const start = await issued(f);
    await expect(f.service.verify(start.credential, { ...start.reference, revision: 1, otp: "111111" }, ip)).rejects.toThrow();
    const result = await f.service.verify(start.credential, { ...start.reference, revision: 1, otp: f.sms.sentMessages[0]!.otp }, ip);
    expect(result.draft.mobileVerified).toBe(true);
    expect(result.draft.expiresAt).toEqual(start.draft.expiresAt);
    await expect(f.service.get(start.credential)).rejects.toThrow();
    expect((await f.drafts.findMobileById(result.draft.id))?.verifiedMobile?.phone).toBe(phone);
  });
  it("rejects stale and cross-draft challenges and preserves request correlation", async () => {
    const f = fixture();
    const start = await f.service.start(phone);
    const input = { revision: 1, requestId: randomUUID(), captchaToken: "synthetic" };
    const first = await f.service.issue(start.credential, input, ip);
    expect(await f.service.issue(start.credential, input, ip)).toEqual(first);
    expect(f.sms.sentMessages).toHaveLength(1);
    if (first.delivery !== "accepted") throw new Error("Expected accepted delivery");
    const other = await f.service.start(alternate);
    const otp = f.sms.sentMessages[0]!.otp;
    await expect(f.service.verify(other.credential, { challengeId: first.challengeId, generation: first.generation, revision: 1, otp }, ip)).rejects.toThrow();
    await expect(f.service.verify(start.credential, { challengeId: first.challengeId, generation: first.generation + 1, revision: 1, otp }, ip)).rejects.toThrow();
  });
  it("enforces resend cooldown, rotates the generation and rejects expired OTPs", async () => {
    const f = fixture();
    const start = await issued(f);
    const resend = { ...start.reference, revision: 1, requestId: randomUUID(), captchaToken: "synthetic" };
    await expect(f.service.resend(start.credential, resend, ip)).rejects.toThrow();
    vi.setSystemTime(Date.now() + OTP_CONFIG.RESEND_COOLDOWN_MS);
    const result = await f.service.resend(start.credential, { ...resend, requestId: randomUUID() }, ip);
    if (result.delivery !== "accepted") throw new Error("Expected replacement delivery");
    expect(result.generation).toBeGreaterThan(start.reference.generation);
    const otp = f.sms.sentMessages.at(-1)!.otp;
    await expect(f.service.verify(start.credential, { ...start.reference, revision: 1, otp }, ip)).rejects.toThrow();
    vi.setSystemTime(Date.now() + OTP_CONFIG.VALIDITY_MS + 1);
    await expect(f.service.verify(start.credential, { challengeId: result.challengeId, generation: result.generation, revision: 1, otp }, ip)).rejects.toThrow();
  });
  it("invalidates old live OTPs and preserves original expiry and abuse budgets on restart", async () => {
    const f = fixture();
    const start = await issued(f);
    const before = await OtpRateLimitModel.countDocuments();
    const restarted = await f.service.restart(start.credential, 1, alternate, ip);
    expect(restarted.draft.id).toBe(start.draft.id);
    expect(restarted.draft.expiresAt).toEqual(start.draft.expiresAt);
    expect(await OtpRateLimitModel.countDocuments()).toBe(before);
    expect((await OtpChallengeModel.findById(start.reference.challengeId))?.status).toBe(OtpStatus.INVALIDATED);
    await expect(f.service.get(start.credential)).rejects.toThrow();
    await expect(f.service.verify(restarted.credential, { ...start.reference, revision: restarted.draft.revision, otp: f.sms.sentMessages[0]!.otp }, ip)).rejects.toThrow();
  });
  it("preserves subject send budgets across repeated mobile restarts", async () => {
    const f = fixture();
    let current = await f.service.start(phone);
    for (let count = 0; count < 5; count++) {
      const result = await f.service.issue(current.credential, { revision: current.draft.revision, requestId: randomUUID(), captchaToken: "synthetic" }, ip);
      expect(result.delivery).toBe("accepted");
      current = await f.service.restart(current.credential, current.draft.revision, count % 2 === 0 ? alternate : phone, ip);
      vi.setSystemTime(Date.now() + OTP_CONFIG.RESEND_COOLDOWN_MS);
    }
    await expect(f.service.issue(current.credential, { revision: current.draft.revision, requestId: randomUUID(), captchaToken: "synthetic" }, ip)).rejects.toThrow();
    expect(f.sms.sentMessages).toHaveLength(5);
  });
  it("prevents late Fake SMS acceptance from resurrecting a restarted operation", async () => {
    let signalStarted!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => { signalStarted = resolve; });
    const proceed = new Promise<void>((resolve) => { release = resolve; });
    const f = fixture(new FakeSmsService("test", async () => { signalStarted(); await proceed; return { outcome: "accepted", providerMessageId: "synthetic" }; }));
    const initial = await f.service.start(phone);
    const pending = f.service.issue(initial.credential, { revision: 1, requestId: randomUUID(), captchaToken: "synthetic" }, ip).then((value) => ({ value }), (error: unknown) => ({ error }));
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([started, pending.then(() => { throw new Error("Dispatch settled before barrier"); }),
        new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error("Dispatch barrier timeout")), 5000); })]);
      await f.service.restart(initial.credential, 1, alternate, ip);
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
      release();
      await pending;
    }
    expect(await pending).toMatchObject({ value: { delivery: "uncertain" } });
    expect(await OtpChallengeModel.countDocuments({ status: OtpStatus.ACTIVE })).toBe(0);
    expect(await OtpChallengeModel.countDocuments({ status: OtpStatus.INVALIDATED })).toBe(1);
  });
  it("prevents a verified OTP proof from elevating a restarted registration", async () => {
    const f = fixture();
    const start = await issued(f);
    const verify = f.verifyUseCase.executeRevised.bind(f.verifyUseCase);
    let entered!: () => void;
    let release!: () => void;
    const verifiedProof = new Promise<void>((resolve) => { entered = resolve; });
    const proceed = new Promise<void>((resolve) => { release = resolve; });
    vi.spyOn(f.verifyUseCase, "executeRevised").mockImplementationOnce(async (input, authorization) => {
      const result = await verify(input, authorization);
      entered();
      await proceed;
      return result;
    });
    const pending = f.service.verify(start.credential, { ...start.reference, revision: 1, otp: f.sms.sentMessages[0]!.otp }, ip)
      .then((value) => ({ value }), (error: unknown) => ({ error }));
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([verifiedProof, pending.then(() => { throw new Error("Verification settled before barrier"); }),
        new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error("Verification barrier timeout")), 5000); })]);
      const restarted = await f.service.restart(start.credential, 1, alternate, ip);
      expect(restarted.draft.mobileVerified).toBe(false);
      expect((await f.drafts.findMobileById(restarted.draft.id))?.verifiedMobile).toBeNull();
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
      release();
      await pending;
    }
    expect(await pending).toHaveProperty("error");
    expect((await OtpChallengeModel.findById(start.reference.challengeId))?.status).toBe(OtpStatus.INVALIDATED);
  });
  it("clears all saved registration data and the previous verified grant on restart", async () => {
    const f = fixture();
    const result = await complete(f);
    const before = await f.drafts.findMobileById(result.selected.id);
    const restarted = await f.service.restart(result.credential, result.selected.revision, alternate, ip);
    const after = await f.drafts.findMobileById(result.selected.id);
    expect(after).toMatchObject({ proposedPhone: alternate, verifiedMobile: null, personalDetails: null, presentAddress: null,
      permanentAddress: null, selectedCourse: null, selectedVehicleClassIds: [] });
    expect(after?.expiresAt).toEqual(before?.expiresAt);
    expect(restarted.draft.mobileVerified).toBe(false);
    await expect(f.service.submit(result.credential, result.submit, ip)).rejects.toThrow();
  });
  it("excludes private Course fields and uses controlled vehicle labels", async () => {
    const f = fixture();
    const result = await complete(f);
    expect(await f.service.listCourses(result.credential)).toMatchObject({ items: [{ id: result.active.id, version: result.active.version,
      includesTheory: true, vehicleClasses: [{ id: result.vehicle.id, label: "Light Motor Vehicle" }] }], total: 1 });
    const serialized = JSON.stringify(await f.service.listCourses(result.credential));
    for (const value of ["amountMinor", "currency", "submissionFence", "Private course", "Arbitrary pricing text", "Private description", "INTERNAL"]) {
      expect(serialized.includes(value)).toBe(false);
    }
    await f.references.updateStatus(result.vehicle.id, false);
    expect((await f.service.listCourses(result.credential)).total).toBe(0);
  });
  it("excludes unidentified and inactive references before pagination while preserving administrative visibility", async () => {
    const f = fixture();
    const ready = await complete(f);
    const reference = (code: string) => f.references.create({ type: MasterDataType.VEHICLE_CLASS, code,
      name: "Private editable label", description: null, sortOrder: 0, isActive: true });
    const unknown = await reference("UNKNOWN_CLASS");
    const inactive = await reference("MCWG");
    const withoutGear = await reference("MCWOG");
    const transport = await reference("TRANS");
    const addCourse = async (code: string, name: string, ids: string[]) => {
      const created = await transactions.execute((context) => f.courses.create({ code, name, description: "Private package text",
        vehicleClassIds: ids, includesTheory: false, amountMinor: 500000 }, ready.actor, new Date(), context));
      const active = await transactions.execute((context) => f.courses.activate({ id: created.id, expectedVersion: created.version,
        updatedByUserId: ready.actor, updatedAt: new Date() }, context));
      if (!active) throw new Error("Synthetic course activation failed");
      return active;
    };
    const unknownOnly = await addCourse("UNKNOWN", "A unknown", [unknown.id]);
    const mixed = await addCourse("MIXED", "B mixed", [ready.vehicle.id, unknown.id]);
    const inactiveOnly = await addCourse("INACTIVE", "C inactive", [inactive.id]);
    const recognized = await addCourse("CONTROLLED", "D controlled", [ready.vehicle.id, inactive.id, withoutGear.id, transport.id]);
    const activePage = await f.service.listCourses(ready.credential, 1, 1);
    expect(activePage.total).toBe(3);
    await f.references.updateStatus(inactive.id, false);
    const filteredPage = await f.service.listCourses(ready.credential, 1, 1);
    expect(filteredPage).toMatchObject({ page: 1, limit: 1, total: 1, totalPages: 1, items: [{ id: ready.active.id }] });
    expect((await f.service.listCourses(ready.credential, 2, 1)).items).toEqual([]);
    await f.references.updateStatus(inactive.id, true);
    const eligible = await f.service.listCourses(ready.credential, 2, 1);
    expect(eligible).toMatchObject({ total: 3, totalPages: 3, items: [{ id: recognized.id, vehicleClasses: [
      { id: ready.vehicle.id, label: "Light Motor Vehicle" }, { id: inactive.id, label: "Motorcycle With Gear" },
      { id: withoutGear.id, label: "Motorcycle Without Gear" }, { id: transport.id, label: "Heavy / Transport Vehicle" },
    ] }] });
    expect((await f.service.listCourses(ready.credential, 3, 1)).items.map((item) => item.id)).toEqual([ready.active.id]);
    const serialized = JSON.stringify(eligible);
    for (const privateField of ["amountMinor", "currency", "submissionFence", "Private editable label", "Private package text", "CONTROLLED", "D controlled"]) {
      expect(serialized.includes(privateField)).toBe(false);
    }
    for (const course of [unknownOnly, mixed]) {
      await expect(f.service.select(ready.credential, ready.selected.revision, course.id, course.version))
        .rejects.toMatchObject({ errorCode: ErrorCode.COURSE_PACKAGE_UNAVAILABLE });
    }
    await f.references.updateStatus(inactive.id, false);
    await expect(f.service.select(ready.credential, ready.selected.revision, inactiveOnly.id, inactiveOnly.version))
      .rejects.toMatchObject({ errorCode: ErrorCode.COURSE_PACKAGE_UNAVAILABLE });
    expect((await f.service.get(ready.credential)).revision).toBe(ready.selected.revision);
    const admin = await f.courses.listAdmin({ isActive: true }, validateCoursePagination(1, 10));
    expect(admin.total).toBe(5);
    expect(admin.items.map((item) => item.id)).toEqual(expect.arrayContaining([unknownOnly.id, mixed.id, inactiveOnly.id, recognized.id, ready.active.id]));
  }, 30000);
  it("rolls back final submission when an authoritative selected vehicle code becomes unidentified", async () => {
    const f = fixture();
    const ready = await complete(f);
    assertTestDatabase();
    // Codes are immutable in normal administration. Simulate an out-of-band reference reconciliation in driveflow_test.
    const changed = await MasterDataModel.collection.updateOne({ _id: new Types.ObjectId(ready.vehicle.id) }, { $set: { code: "UNIDENTIFIED" } });
    expect(changed.modifiedCount).toBe(1);
    const courseBefore = await CoursePackageModel.findById(ready.active.id).lean().exec();
    const refBefore = await MasterDataModel.findById(ready.vehicle.id).select("+referenceFence").lean().exec();
    const draftBefore = await f.drafts.findMobileById(ready.selected.id);
    if (!courseBefore || !refBefore || !draftBefore) throw new Error("Missing synthetic registration state");
    await expect(f.service.submit(ready.credential, ready.submit, ip)).rejects.toMatchObject({ errorCode: ErrorCode.COURSE_PACKAGE_UNAVAILABLE });
    expect(await UserModel.countDocuments()).toBe(0);
    expect(await StudentProfileModel.countDocuments()).toBe(0);
    expect(await f.drafts.findMobileById(ready.selected.id)).toEqual(draftBefore);
    expect((await CoursePackageModel.findById(ready.active.id).lean().exec())?.submissionFence).toBe(courseBefore?.submissionFence);
    expect((await MasterDataModel.findById(ready.vehicle.id).select("+referenceFence").lean().exec())?.referenceFence).toBe(refBefore?.referenceFence);
    expect((await f.service.get(ready.credential)).revision).toBe(ready.selected.revision);
    expect((await f.service.listCourses(ready.credential)).total).toBe(0);
  });
  it("prevents late replacement SMS acceptance from resurrecting a finalized registration", async () => {
    let entered!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const proceed = new Promise<void>((resolve) => { release = resolve; });
    let dispatches = 0;
    const f = fixture(new FakeSmsService("test", async () => {
      dispatches++;
      if (dispatches === 2) { entered(); await proceed; }
      return { outcome: "accepted", providerMessageId: "synthetic" };
    }));
    const initial = await issued(f);
    const originalOtp = f.sms.sentMessages[0]!.otp;
    vi.setSystemTime(Date.now() + OTP_CONFIG.RESEND_COOLDOWN_MS);
    let deliverySettled = false;
    const pending = f.service.resend(initial.credential, { ...initial.reference, revision: initial.draft.revision,
      requestId: randomUUID(), captchaToken: "synthetic" }, ip).then((value) => { deliverySettled = true; return { value }; },
      (error: unknown) => { deliverySettled = true; return { error }; });
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let finalCredential: string | undefined;
    let finalized: Awaited<ReturnType<typeof f.drafts.findMobileById>> = null;
    let consumedAt: Date | null = null;
    try {
      await Promise.race([started, pending.then(() => { throw new Error("Replacement settled before barrier"); }),
        new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error("Replacement barrier timeout")), 5000); })]);
      expect(await OtpChallengeModel.findById(initial.reference.challengeId).select("+pendingDelivery"))
        .toMatchObject({ status: OtpStatus.ACTIVE, pendingDelivery: { generation: initial.reference.generation + 1 } });
      const access = await f.service.verify(initial.credential, { ...initial.reference, revision: initial.draft.revision, otp: originalOtp }, ip);
      finalCredential = access.credential;
      await expect(f.service.get(initial.credential)).rejects.toThrow();
      const ready = await completeVerified(f, access);
      expect(await f.service.submit(ready.credential, ready.submit, ip)).toEqual({ activated: true, loginRequired: true });
      finalized = await f.drafts.findMobileById(initial.draft.id);
      expect(finalized).toMatchObject({ status: RegistrationDraftStatus.ACTIVATED, verifiedMobile: null, selectedCourse: null });
      const consumed = await OtpChallengeModel.findById(initial.reference.challengeId).select("+pendingDelivery +otpHash");
      expect(consumed).toMatchObject({ status: OtpStatus.CONSUMED, pendingDelivery: null, otpHash: null });
      consumedAt = consumed?.consumedAt ?? null;
      expect(consumedAt).toBeInstanceOf(Date);
      expect(deliverySettled).toBe(false);
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
      release();
      await pending;
    }
    expect(await pending).toMatchObject({ value: { delivery: "uncertain" } });
    expect(await f.drafts.findMobileById(initial.draft.id)).toEqual(finalized);
    expect(await OtpChallengeModel.findById(initial.reference.challengeId).select("+pendingDelivery +otpHash"))
      .toMatchObject({ status: OtpStatus.CONSUMED, consumedAt, pendingDelivery: null, otpHash: null });
    expect(await OtpChallengeModel.countDocuments({ subjectId: initial.draft.id })).toBe(1);
    expect(await OtpChallengeModel.countDocuments({ subjectId: initial.draft.id, status: { $in: [OtpStatus.PENDING_DELIVERY, OtpStatus.ACTIVE, OtpStatus.VERIFIED] } })).toBe(0);
    expect(await OtpChallengeModel.countDocuments({ subjectId: initial.draft.id, pendingDelivery: { $ne: null } })).toBe(0);
    expect(await UserModel.countDocuments()).toBe(1);
    expect(await StudentProfileModel.countDocuments()).toBe(1);
    expect(await StudentProfileModel.countDocuments({ originatingDraftId: initial.draft.id, courseSnapshot: { $exists: true } })).toBe(1);
    expect(await RegistrationDraftSessionModel.countDocuments({ draftId: initial.draft.id, revokedAt: null })).toBe(0);
    await expect(f.service.get(initial.credential)).rejects.toThrow();
    if (!finalCredential) throw new Error("Missing rotated credential");
    await expect(f.service.get(finalCredential)).rejects.toThrow();
    expect(dispatches).toBe(2);
    expect(f.sms.sentMessages).toHaveLength(2);
  }, 30000);
  it("commits exactly one pending mobile-only account, immutable snapshot and pending payment", async () => {
    const f = fixture();
    const ready = await complete(f);
    const results = await Promise.allSettled([f.service.submit(ready.credential, ready.submit, ip), f.service.submit(ready.credential, ready.submit, ip)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const user = await f.users.findByVerifiedStudentPhone(phone);
    expect(user).toMatchObject({ email: null, role: UserRole.STUDENT, accountStatus: AccountStatus.ACTIVE, verificationStatus: VerificationStatus.PENDING,
      isPhoneVerified: true, isEmailVerified: false, securityVersion: 1 });
    if (!user) throw new Error("Missing student");
    expect(await f.passwords.compare(password, user.passwordHash)).toBe(true);
    const profile = await StudentProfileModel.findOne({ userId: user.id }).select("+courseSnapshot +payment").lean().exec();
    expect(profile).toMatchObject({ originatingDraftId: new Types.ObjectId(ready.selected.id),
      courseSnapshot: { amountMinor: 1200000, currency: "INR", version: ready.active.version }, payment: { status: "PENDING", confirmedByUserId: null, confirmedAt: null } });
    expect(await StudentProfileModel.countDocuments({ userId: user.id })).toBe(1);
    expect(await f.drafts.findMobileById(ready.selected.id)).toMatchObject({ status: RegistrationDraftStatus.ACTIVATED, proposedPhone: null,
      verifiedMobile: null, personalDetails: null, presentAddress: null, permanentAddress: null, selectedCourse: null });
    await expect(f.service.get(ready.credential)).rejects.toThrow();
    await transactions.execute((context) => f.courses.update({ id: ready.active.id, expectedVersion: ready.active.version, updatedByUserId: ready.actor,
      updatedAt: new Date() }, { amountMinor: 2000000 }, context));
    expect((await StudentProfileModel.findById(profile?._id).select("+courseSnapshot").lean().exec())?.courseSnapshot?.amountMinor).toBe(1200000);
  }, 30000);
  it("retries the full transaction without re-redeeming CAPTCHA or duplicating account or profile", async () => {
    const f = fixture();
    const ready = await complete(f);
    const create = f.profiles.create.bind(f.profiles);
    const write = vi.spyOn(f.profiles, "create").mockImplementationOnce(async (data, context) => {
      await create(data, context);
      const transient = new mongo.MongoServerError({ code: 112, errmsg: "Synthetic write conflict" });
      transient.addErrorLabel("TransientTransactionError");
      throw transient;
    });
    const captchaCount = f.captcha.verify.mock.calls.length;
    expect(await f.service.submit(ready.credential, ready.submit, ip)).toEqual({ activated: true, loginRequired: true });
    expect(write).toHaveBeenCalledTimes(2);
    expect(f.captcha.verify.mock.calls.length).toBe(captchaCount + 1);
    expect(await UserModel.countDocuments({ phone })).toBe(1);
    expect(await StudentProfileModel.countDocuments()).toBe(1);
  }, 30000);
  it("rolls back user creation if profile persistence fails", async () => {
    const f = fixture();
    const ready = await complete(f);
    vi.spyOn(f.profiles, "create").mockRejectedValueOnce(new Error("Synthetic persistence failure"));
    await expect(f.service.submit(ready.credential, ready.submit, ip)).rejects.toThrow();
    expect(await UserModel.countDocuments({ phone })).toBe(0);
    expect(await StudentProfileModel.countDocuments()).toBe(0);
    expect((await f.service.get(ready.credential)).revision).toBe(ready.selected.revision);
  });
  it("does not disclose registered mobile ownership during OTP issuance and rejects duplicate submission", async () => {
    const f = fixture();
    await transactions.execute((context) => f.users.createVerifiedMobileStudent({ phone, passwordHash: "synthetic-hash" }, context));
    const ready = await complete(f);
    await expect(f.service.submit(ready.credential, ready.submit, ip)).rejects.toThrow();
    expect(await UserModel.countDocuments({ phone })).toBe(1);
    expect(await StudentProfileModel.countDocuments()).toBe(0);
  });
  it("rejects stale Course prices and leaves account and draft unfinalized", async () => {
    const f = fixture();
    const ready = await complete(f);
    await transactions.execute((context) => f.courses.update({ id: ready.active.id, expectedVersion: ready.active.version, updatedByUserId: ready.actor,
      updatedAt: new Date() }, { amountMinor: 2000000 }, context));
    await expect(f.service.submit(ready.credential, ready.submit, ip)).rejects.toMatchObject({ errorCode: ErrorCode.COURSE_PACKAGE_VERSION_CONFLICT });
    expect(await UserModel.countDocuments()).toBe(0);
    expect(await StudentProfileModel.countDocuments()).toBe(0);
    expect((await f.drafts.findMobileById(ready.selected.id))?.status).toBe(RegistrationDraftStatus.IN_PROGRESS);
  });
  it.each(["restart", "price", "deactivate"] as const)("rejects final submission when %s wins before the submission transaction", async (operation) => {
    const f = fixture();
    const ready = await complete(f);
    let entered!: () => void;
    let release!: () => void;
    const enteredCaptcha = new Promise<void>((resolve) => { entered = resolve; });
    const proceed = new Promise<void>((resolve) => { release = resolve; });
    f.captcha.verify.mockImplementationOnce(async () => { entered(); await proceed; return { verified: true }; });
    const pending = f.service.submit(ready.credential, ready.submit, ip).then((value) => ({ value }), (error: unknown) => ({ error }));
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([enteredCaptcha, pending.then(() => { throw new Error("Submission settled before barrier"); }),
        new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error("CAPTCHA barrier timeout")), 5000); })]);
      if (operation === "restart") await f.service.restart(ready.credential, ready.selected.revision, alternate, ip);
      else {
        const condition = { id: ready.active.id, expectedVersion: ready.active.version, updatedByUserId: ready.actor, updatedAt: new Date() };
        if (operation === "price") await transactions.execute((context) => f.courses.update(condition, { amountMinor: 2000000 }, context));
        else await transactions.execute((context) => f.courses.deactivate(condition, context));
      }
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
      release();
      await pending;
    }
    expect(await pending).toHaveProperty("error");
    expect(await UserModel.countDocuments()).toBe(0);
    expect(await StudentProfileModel.countDocuments()).toBe(0);
  });
  it("rejects incomplete or invalid references and inactive courses without finalizing registration", async () => {
    const f = fixture();
    const ready = await complete(f);
    await f.references.updateStatus(ready.vehicle.id, false);
    await expect(f.service.submit(ready.credential, ready.submit, ip)).rejects.toThrow();
    expect(await UserModel.countDocuments()).toBe(0);
    expect(await StudentProfileModel.countDocuments()).toBe(0);
    await f.references.updateStatus(ready.vehicle.id, true);
    await transactions.execute((context) => f.courses.deactivate({ id: ready.active.id, expectedVersion: ready.active.version,
      updatedByUserId: ready.actor, updatedAt: new Date() }, context));
    expect((await f.service.listCourses(ready.credential)).total).toBe(0);
    await expect(f.service.select(ready.credential, ready.selected.revision, ready.active.id, ready.active.version)).rejects.toThrow();
    expect((await f.service.get(ready.credential)).revision).toBe(ready.selected.revision);
  });
  it("rejects password confirmation mismatch and expired sessions", async () => {
    const f = fixture();
    const ready = await complete(f);
    await expect(f.service.submit(ready.credential, { ...ready.submit, passwordConfirmation: "different" }, ip)).rejects.toThrow();
    await RegistrationDraftSessionModel.updateMany({ draftId: ready.selected.id }, { $set: { expiresAt: new Date(0) } });
    await expect(f.service.submit(ready.credential, ready.submit, ip)).rejects.toThrow();
    expect(await UserModel.countDocuments()).toBe(0);
  });
  it("mounts the revised HTTP routes only with both prerequisites and rotates the restricted cookie", async () => {
    const f = fixture();
    diContainer.registerInstance(DI_TOKENS.STUDENTS.MOBILE_REGISTRATION, f.service);
    const route = env.API_PREFIX + "/students/mobile-registration";
    const origin = new URL(env.CLIENT_URL).origin;
    const disabled = createApp(diContainer, false, true);
    expect((await request(disabled).post(route).set("Origin", origin).send({ phone })).status).toBe(404);
    const app = createApp(diContainer, true, true);
    expect((await request(app).post(route).set("Origin", origin).send({ phone, email: "legacy@example.test" })).status).toBe(400);
    const started = await request(app).post(route).set("Origin", origin).send({ phone });
    expect(started.status).toBe(201);
    expect(started.headers["cache-control"]).toBe("no-store");
    const cookies = started.get("set-cookie");
    const cookie = Array.isArray(cookies) ? cookies[0] : cookies;
    if (!cookie) throw new Error("Missing restricted cookie");
    expect(cookie).toContain("HttpOnly");
    const restricted = cookie.split(";")[0];
    expect((await request(app).get(route + "/courses").set("Cookie", restricted)).status).toBe(401);
    expect((await request(app).get(env.API_PREFIX + "/auth/me").set("Cookie", restricted)).status).toBe(401);
    const dispatched = await request(app).post(route + "/otp/issue").set("Origin", origin).set("Cookie", restricted)
      .send({ revision: 1, requestId: randomUUID(), captchaToken: "synthetic" });
    expect(dispatched.status).toBe(200);
    const data = dispatched.body.data;
    const elevated = await request(app).post(route + "/otp/verify").set("Origin", origin).set("Cookie", restricted)
      .send({ revision: 1, challengeId: data.challengeId, generation: data.generation, otp: f.sms.sentMessages[0]!.otp });
    expect(elevated.status).toBe(200);
    expect(elevated.body.data.mobileVerified).toBe(true);
    const elevatedCookies = elevated.get("set-cookie");
    const elevatedCookie = Array.isArray(elevatedCookies) ? elevatedCookies[0] : elevatedCookies;
    if (!elevatedCookie) throw new Error("Missing rotated restricted cookie");
    expect(elevatedCookie.split(";")[0]).not.toBe(restricted);
    expect((await request(app).get(route).set("Cookie", restricted)).status).toBe(401);
    expect((await request(app).get(route + "/courses").set("Cookie", elevatedCookie.split(";")[0])).status).toBe(200);
    const mixedCookies = elevatedCookie.split(";")[0] + "; " + CookieName.ACCESS_TOKEN + "=invalid";
    expect((await request(app).get(env.API_PREFIX + "/master-data/qualifications").set("Cookie", mixedCookies)).status).toBe(200);
    expect((await request(app).get(env.API_PREFIX + "/master-data/vehicle-classes").set("Cookie", elevatedCookie.split(";")[0])).status).toBe(403);
  });
  it("lets a pending student log in by mobile but denies Master Data and legacy registration bypass", async () => {
    const f = fixture();
    const ready = await complete(f);
    await f.service.submit(ready.credential, ready.submit, ip);
    diContainer.registerInstance(DI_TOKENS.STUDENTS.MOBILE_REGISTRATION, f.service);
    const app = createApp(diContainer, true, true);
    const origin = new URL(env.CLIENT_URL).origin;
    const login = await request(app).post(env.API_PREFIX + "/auth/login").set("Origin", origin).send({ phone, password });
    expect(login.status).toBe(200);
    const header: unknown = login.headers["set-cookie"];
    const cookies = Array.isArray(header) ? header.filter((cookie): cookie is string => typeof cookie === "string") : typeof header === "string" ? [header] : [];
    const access = cookies.find((cookie) => cookie.startsWith(CookieName.ACCESS_TOKEN + "="))?.split(";")[0];
    if (!access) throw new Error("Missing synthetic login cookie");
    const me = await request(app).get(env.API_PREFIX + "/auth/me").set("Cookie", access);
    expect(me.status).toBe(200);
    expect(JSON.stringify(me.body)).not.toMatch(/amountMinor|courseSnapshot|confirmedByUserId|passwordHash/);
    expect((await request(app).get(env.API_PREFIX + "/master-data/vehicle-classes").set("Cookie", access)).status).toBe(403);
    expect((await request(app).post(env.API_PREFIX + "/auth/register/student").set("Origin", origin).send({ email: "legacy@example.test", password })).status).toBe(404);
    expect((await request(app).post(env.API_PREFIX + "/students/mobile-registration").send({ phone: alternate })).status).toBe(403);
    assertTestDatabase();
    await UserModel.updateOne({ phone }, { $set: { accountStatus: AccountStatus.BLOCKED } });
    expect((await request(app).get(env.API_PREFIX + "/auth/me").set("Cookie", access)).status).toBe(403);
  }, 30000);
});
