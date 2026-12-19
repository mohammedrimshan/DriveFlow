import { afterEach, describe, expect, it, vi } from "vitest";

import { REGISTRATION_DRAFT_CONFIG } from "../../../src/config/registration-draft.config.js";
import type { ResolveOtpAuthorization } from "../../../src/modules/otp/application/services/otp-authorization.js";
import { SelfRegistrationAccessService } from "../../../src/modules/students/application/services/self-registration-access.js";
import {
  addressSchema, personalDetailsSchema, presentAddressSchema, SelfRegistrationValidation,
} from "../../../src/modules/students/application/services/self-registration-validation.js";
import { ActivateSelfRegistrationUseCase } from "../../../src/modules/students/application/use-cases/activate-self-registration.use-case.js";
import { CreateSelfRegistrationDraftUseCase } from "../../../src/modules/students/application/use-cases/create-self-registration-draft.use-case.js";
import { GetSelfRegistrationDraftUseCase } from "../../../src/modules/students/application/use-cases/get-self-registration-draft.use-case.js";
import { SaveSelfRegistrationStepUseCase } from "../../../src/modules/students/application/use-cases/save-self-registration-step.use-case.js";
import { SelfRegistrationOtpUseCase } from "../../../src/modules/students/application/use-cases/self-registration-otp.use-case.js";
import type { IRegistrationDraftSession } from "../../../src/modules/students/domain/entities/registration-draft-session.entity.js";
import type { IStudentRegistrationDraft } from "../../../src/modules/students/domain/entities/student-registration-draft.entity.js";
import type { IRegistrationDraftSessionRepository } from "../../../src/modules/students/domain/repositories/registration-draft-session.repository.interface.js";
import type { IStudentRegistrationDraftRepository } from "../../../src/modules/students/domain/repositories/student-registration-draft.repository.interface.js";
import type { ICaptchaVerificationService } from "../../../src/modules/students/domain/services/captcha-verification.service.interface.js";
import { RegistrationCredentialService } from "../../../src/modules/students/infrastructure/services/registration-credential.service.js";
import {
  AccountStatus, AddressMode, BloodGroup, Gender, LocationType, MasterDataType, OtpChannel, RegistrationDraftSessionScope,
  RegistrationDraftStatus, RelationType, ResidenceType, UserRole, VerificationStatus,
} from "../../../src/shared/constants/enums/index.js";
import { ValidationError } from "../../../src/shared/errors/index.js";
import type { ITransactionManager } from "../../../src/shared/interfaces/transaction-manager.interface.js";

const email = "student@example.com", phone = "+919876543210", password = "Offline-password1";
const ip = "127.0.0.1";
const countryId = "a".repeat(24), qualificationId = "b".repeat(24), vehicleId = "c".repeat(24);
const emailId = "d".repeat(24), smsId = "e".repeat(24);
const details = {
  firstName: "Student", middleName: null, lastName: null, relationshipType: Object.values(RelationType)[0],
  relatedPersonName: "Parent", gender: Object.values(Gender)[0], dateOfBirth: "2000-02-29",
  placeOfBirth: null, countryOfBirthId: countryId, qualificationId, bloodGroup: Object.values(BloodGroup)[0],
  landlineNumber: null, emergencyContactNumber: null, identificationMark1: null, identificationMark2: null,
};
const address = {
  countryId, mode: AddressMode.MANUAL as const, residenceType: ResidenceType.TOWN, addressLine1: "House",
  addressLine2: null, addressLine3: null, pincode: "123456", stateName: "Tamil Nadu", districtName: "District",
  subDistrictName: "Subdistrict", localityName: "Locality", residenceDuration: { years: 1, months: 2 },
};

function fixture() {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  let draft: IStudentRegistrationDraft | null = null;
  let session: IRegistrationDraftSession | null = null;
  let verified = new Map<string, string>();
  let users = 0, profiles = 0;
  let inTransaction = false;
  const context = { transactionId: "test" };
  const credentials = new RegistrationCredentialService();
  const transactions: ITransactionManager = {
    async execute(operation) {
      expect(inTransaction).toBe(false);
      const snapshot = structuredClone({ draft, session, verified, users, profiles });
      inTransaction = true;
      try { return await operation(context); }
      catch (error) {
        ({ draft, session, verified, users, profiles } = snapshot);
        throw error;
      } finally { inTransaction = false; }
    },
  };
  const drafts: Pick<IStudentRegistrationDraftRepository, "create" | "findById" | "authorizeVerifiedContacts" |
    "updateRegistrationStep" | "activateVerifiedSelfRegistration"> = {
    async create(data, transaction) {
      expect(transaction).toBe(context);
      return draft = { ...data, id: "draft", createdAt: new Date(), updatedAt: new Date(),
        verifiedContacts: null, emailVerificationRevision: 0, phoneVerificationRevision: 0 };
    },
    async findById() { return draft; },
    async authorizeVerifiedContacts(condition, binding, sessionId, expiresAt, transaction) {
      expect(transaction).toBe(context);
      if (!draft || draft.revision !== condition.expectedRevision || draft.proposedEmail !== binding.email ||
        draft.proposedPhone !== binding.phone) return null;
      return draft = { ...draft, revision: draft.revision + 1, verifiedContacts: { sessionId, expiresAt, verifiedAt: condition.now } };
    },
    async updateRegistrationStep(condition, step, transaction) {
      expect(transaction).toBe(context);
      if (!draft || draft.revision !== condition.expectedRevision || !draft.verifiedContacts) return null;
      const { step: _kind, ...data } = step;
      return draft = { ...draft, ...data, revision: draft.revision + 1 };
    },
    async activateVerifiedSelfRegistration(condition, _binding, userId, purgeAt, transaction) {
      expect(transaction).toBe(context);
      if (!draft || draft.revision !== condition.expectedRevision) return null;
      return draft = { ...draft, status: RegistrationDraftStatus.ACTIVATED, activatedUserId: userId, purgeAt,
        proposedEmail: null, proposedPhone: null, verifiedContacts: null, personalDetails: null,
        presentAddress: null, permanentAddress: null, selectedVehicleClassIds: [] };
    },
  };
  const sessions: Pick<IRegistrationDraftSessionRepository, "create" | "findActiveByCredentialHash" |
    "touchActive" | "rotateAfterContactVerification" | "revokeAllByDraftId"> = {
    async create(data, transaction) {
      expect(transaction).toBe(context);
      return session = { ...data, id: "session", createdAt: new Date(), updatedAt: new Date() };
    },
    async findActiveByCredentialHash(hash, now) {
      return session?.credentialHash === hash && !session.revokedAt && session.expiresAt > now ? session : null;
    },
    async touchActive(current, _now, transaction) {
      expect(transaction).toBe(context);
      return session?.credentialHash === current.credentialHash && session.revokedAt === null;
    },
    async rotateAfterContactVerification(condition, replacement, transaction) {
      expect(transaction).toBe(context);
      if (session?.credentialHash !== condition.currentCredentialHash ||
        session.scope !== RegistrationDraftSessionScope.SELF_REGISTRATION) return null;
      return session = { ...session, ...replacement, scope: RegistrationDraftSessionScope.CONTACT_VERIFIED_REGISTRATION };
    },
    async revokeAllByDraftId(_id, now, transaction) {
      expect(transaction).toBe(context);
      if (session) session = { ...session, revokedAt: now };
    },
  };
  const identity = async (authorize: ResolveOtpAuthorization, channel?: OtpChannel) => {
    const value = await authorize(context, channel);
    return value ? JSON.stringify([value.channel, value.destination, value.operation]) : "";
  };
  let failSmsProof = false;
  const otp = new SelfRegistrationOtpUseCase(
    new SelfRegistrationAccessService(drafts, sessions, credentials), drafts, sessions, credentials, transactions,
    { async executeRegistrationPair(emailAuthorization, smsAuthorization) {
      await transactions.execute(async () => {
        expect(await identity(emailAuthorization)).toContain(email);
        expect(await identity(smsAuthorization)).toContain(phone);
      });
      return { email: { channel: OtpChannel.EMAIL, challengeId: emailId, delivery: "accepted" },
        sms: { channel: OtpChannel.SMS, delivery: "failed" } };
    } },
    { async execute(challengeId, authorization) {
      await transactions.execute(async () => { expect(await identity(authorization, OtpChannel.SMS)).toContain(phone); });
      return { channel: OtpChannel.SMS, challengeId, delivery: "accepted" };
    } },
    { async execute(input, authorization) {
      if (input.otp !== "123456") throw new ValidationError("Invalid OTP");
      await transactions.execute(async () => verified.set(input.challengeId, await identity(authorization)));
      return { challengeId: input.challengeId, verified: true, proofExpiresIn: 600 };
    } },
    { async isAvailable(id, authorization) { return verified.get(id) === await identity(authorization); },
      async consume(id, authorization) {
        if (verified.get(id) !== await identity(authorization) || (id === smsId && failSmsProof)) {
          throw new ValidationError("Invalid proof");
        }
        verified.delete(id);
      },
    },
  );
  const validation = new SelfRegistrationValidation(
    { async findByIds(ids, transaction) {
      expect(transaction).toBe(context);
      return ids.includes(countryId) ? [{ id: countryId, type: LocationType.COUNTRY, code: "IN", name: "India",
        parentId: null, source: "test", isActive: true, createdAt: new Date(), updatedAt: new Date() }] : [];
    } },
    { async findById(id, transaction) {
      expect(transaction).toBe(context);
      return [qualificationId, vehicleId].includes(id) ? { id, type: id === vehicleId ? MasterDataType.VEHICLE_CLASS : MasterDataType.QUALIFICATION,
        code: "test", name: "Test", description: null, isActive: true, sortOrder: 1, createdAt: new Date(), updatedAt: new Date() } : null;
    } },
    { isSupportedOutsideKerala: (name) => name === "Tamil Nadu" },
  );
  const access = new SelfRegistrationAccessService(drafts, sessions, credentials);
  const save = new SaveSelfRegistrationStepUseCase(access, drafts, validation, transactions);
  const create = new CreateSelfRegistrationDraftUseCase(drafts, sessions, credentials, transactions);
  const get = new GetSelfRegistrationDraftUseCase(access);
  const permittedCaptcha = new Set<string>();
  const usedCaptcha = new Set<string>();
  const captcha: ICaptchaVerificationService = {
    async verify(input) {
      expect(inTransaction).toBe(false);
      if (usedCaptcha.has(input.token)) return { verified: false, reason: "expired-or-replayed" };
      if (!permittedCaptcha.has(input.token) || input.token !== input.expectedBinding) return { verified: false, reason: "invalid" };
      usedCaptcha.add(input.token);
      return { verified: true };
    },
  };
  const profileWrite = vi.fn();
  const activation = new ActivateSelfRegistrationUseCase(access, drafts, sessions,
    { async create(data, transaction) {
      expect(transaction).toBe(context);
      profileWrite(data);
      profiles++;
      return { ...data, id: "profile", createdAt: new Date(), updatedAt: new Date() };
    } },
    { registrationContactsAvailable: vi.fn(async () => true), async createVerifiedSelfRegisteredStudent(data, transaction) {
      expect(transaction).toBe(context);
      users++;
      return { ...data, id: "user", securityVersion: 1, accountStatus: AccountStatus.ACTIVE, role: UserRole.STUDENT,
        verificationStatus: VerificationStatus.INCOMPLETE, isEmailVerified: true, isPhoneVerified: true,
        lastLoginAt: null, createdAt: new Date(), updatedAt: new Date() };
    } },
    validation, captcha, { async hash() { expect(inTransaction).toBe(false); return "hash"; }, async compare() { return true; } }, transactions,
  );
  const start = () => create.execute({ email: " Student@Example.com ", phone: "+91 98765-43210" });
  const verifiedDraft = async () => {
    const starting = await start();
    const result = await otp.verifyContacts(starting.credential, { revision: 1,
      email: { challengeId: emailId, otp: "123456" }, sms: { challengeId: smsId, otp: "123456" } }, ip);
    if (!result.complete) throw new Error("Expected verification");
    return result;
  };
  const prepare = async () => {
    const { credential } = await verifiedDraft();
    let current = await get.execute(credential);
    current = await save.execute(credential, { revision: current.revision, step: "personalDetails", personalDetails: details });
    current = await save.execute(credential, { revision: current.revision, step: "addresses", presentAddress: address, permanent: { sameAsPresentAddress: true } });
    current = await save.execute(credential, { revision: current.revision, step: "vehicleClasses", selectedVehicleClassIds: [vehicleId] });
    if (!current.captchaBinding) throw new Error("Expected CAPTCHA binding");
    permittedCaptcha.add(current.captchaBinding);
    return { credential, current, input: { revision: current.revision, captchaToken: current.captchaBinding, password, passwordConfirmation: password } };
  };
  return { start, verifiedDraft, prepare, get, otp, save, activation, profileWrite,
    counts: () => ({ users, profiles }), snapshot: () => ({ draft, session }),
    replaceStoredSteps: (steps: Partial<Pick<IStudentRegistrationDraft, "personalDetails" | "presentAddress">>) => {
      if (draft) draft = { ...draft, ...steps };
    },
    failProof: () => { failSmsProof = true; },
    changeContactRevision: () => { if (draft) draft = { ...draft, emailVerificationRevision: draft.emailVerificationRevision + 1 }; },
    revoke: () => { if (session) session = { ...session, revokedAt: new Date() }; },
  };
}

afterEach(() => vi.useRealTimers());

describe("self-registration input validation", () => {
  it.each([
    ["firstName", 60], ["middleName", 60], ["lastName", 60], ["relatedPersonName", 150],
    ["placeOfBirth", 100], ["identificationMark1", 250], ["identificationMark2", 250],
  ] as const)("accepts the %s limit and rejects one character over it", (field, limit) => {
    expect(personalDetailsSchema.safeParse({ ...details, [field]: "𐐀".repeat(limit) }).success).toBe(true);
    expect(personalDetailsSchema.safeParse({ ...details, [field]: "𐐀".repeat(limit + 1) }).success).toBe(false);
  });

  it("accepts Unicode names, preserves nulls, and rejects invalid name characters", () => {
    const firstName = "അനു O’Neil-Sá D'Souza";
    expect(personalDetailsSchema.parse({ ...details, firstName })).toMatchObject({ firstName, middleName: null, lastName: null });
    for (const invalid of ["Name 1", "Name<script>", "Name\nSurname", "—", null, undefined]) {
      expect(personalDetailsSchema.safeParse({ ...details, firstName: invalid }).success).toBe(false);
    }
  });

  it("normalizes emergency mobiles and preserves the separate nullable landline contract", () => {
    expect(personalDetailsSchema.parse({
      ...details, emergencyContactNumber: "+91 98765-43210", landlineNumber: " 0484-2345678 ",
    })).toMatchObject({ emergencyContactNumber: phone, landlineNumber: "0484-2345678" });
    expect(personalDetailsSchema.parse(details)).toMatchObject({ emergencyContactNumber: null, landlineNumber: null });
    expect(personalDetailsSchema.safeParse({ ...details, emergencyContactNumber: "0484-2345678" }).success).toBe(false);
    expect(personalDetailsSchema.safeParse({ ...details, landlineNumber: " " }).success).toBe(false);
  });

  it.each([
    ["addressLine1", 150], ["addressLine2", 150], ["addressLine3", 150],
    ["stateName", 100], ["districtName", 100], ["subDistrictName", 100], ["localityName", 100],
  ] as const)("shares the %s boundary across present and permanent addresses", (field, limit) => {
    const { residenceDuration, ...permanentAddress } = address;
    for (const [schema, input] of [[presentAddressSchema, address], [addressSchema, permanentAddress]] as const) {
      expect(schema.safeParse({ ...input, [field]: "a".repeat(limit) }).success).toBe(true);
      expect(schema.safeParse({ ...input, [field]: "a".repeat(limit + 1) }).success).toBe(false);
    }
  });

  it("checks PIN ranges and integer duration units", () => {
    for (const pincode of ["100000", "999999"]) {
      expect(presentAddressSchema.safeParse({ ...address, pincode }).success).toBe(true);
    }
    for (const pincode of ["012345", "12345", "1234567", "12345a"]) {
      expect(presentAddressSchema.safeParse({ ...address, pincode }).success).toBe(false);
    }
    for (const residenceDuration of [{ years: 0, months: 0 }, { years: 2, months: 11 }]) {
      expect(presentAddressSchema.safeParse({ ...address, residenceDuration }).success).toBe(true);
    }
    for (const residenceDuration of [
      { years: -1, months: 0 }, { years: 0.5, months: 0 }, { years: 0, months: -1 },
      { years: 0, months: 0.5 }, { years: 0, months: 12 },
    ]) {
      expect(presentAddressSchema.safeParse({ ...address, residenceDuration }).success).toBe(false);
    }
  });
});

describe("self-registration application", () => {
  it("creates a hashed restricted session and rejects invalid, revoked and expired credentials", async () => {
    const f = fixture();
    const created = await f.start();
    expect(f.snapshot().draft?.proposedEmail).toBe(email);
    expect(f.snapshot().draft?.proposedPhone).toBe(phone);
    expect(f.snapshot().session?.credentialHash).not.toBe(created.credential);
    expect(await f.get.execute(created.credential)).not.toHaveProperty("email");
    await expect(f.get.execute("invalid")).rejects.toThrow();
    f.revoke();
    await expect(f.get.execute(created.credential)).rejects.toThrow();
    const other = await f.start();
    vi.advanceTimersByTime(REGISTRATION_DRAFT_CONFIG.DRAFT_SESSION_VALIDITY_MS);
    await expect(f.get.execute(other.credential)).rejects.toThrow();
  });

  it("handles partial delivery and verification, then rotates the original credential", async () => {
    const f = fixture();
    const { credential } = await f.start();
    expect((await f.otp.sendContacts(credential, 1, ip)).sms.delivery).toBe("failed");
    expect((await f.otp.resendContact(credential, 1, smsId, ip)).delivery).toBe("accepted");
    const first = await f.otp.verifyContacts(credential, {
      revision: 1, email: { challengeId: emailId, otp: "123456" }, sms: { challengeId: smsId, otp: "000000" },
    }, ip);
    expect(first).toEqual({ complete: false, emailVerified: true, smsVerified: false });
    const second = await f.otp.verifyContacts(credential, {
      revision: 1, email: { challengeId: emailId }, sms: { challengeId: smsId, otp: "123456" },
    }, ip);
    expect(second.complete).toBe(true);
    if (!second.complete) throw new Error("Expected verification");
    expect(second.draft.email).toBe(email);
    await expect(f.get.execute(credential)).rejects.toThrow();
    expect(f.counts().users).toBe(0);
  });

  it("rejects stale contact bindings and rolls back both proofs on a consumption failure", async () => {
    const f = fixture();
    const { credential } = await f.start();
    const proofs = { revision: 1, email: { challengeId: emailId, otp: "123456" }, sms: { challengeId: smsId } };
    await f.otp.verifyContacts(credential, proofs, ip);
    f.changeContactRevision();
    const retry = { revision: 1, email: { challengeId: emailId }, sms: { challengeId: smsId, otp: "123456" } };
    expect((await f.otp.verifyContacts(credential, retry, ip)).complete).toBe(false);
    f.failProof();
    await expect(f.otp.verifyContacts(credential, { ...retry, email: proofs.email }, ip)).rejects.toThrow();
    expect(await f.get.execute(credential)).toMatchObject({ contactsVerified: false });
  });

  it("validates complete step input and enforces draft revisions", async () => {
    const f = fixture();
    const { credential, draft } = await f.verifiedDraft();
    await expect(f.save.execute(credential, { revision: draft.revision - 1, step: "vehicleClasses", selectedVehicleClassIds: [vehicleId] })).rejects.toThrow();
    await expect(f.save.execute(credential, { revision: draft.revision, step: "vehicleClasses", selectedVehicleClassIds: [vehicleId, vehicleId] })).rejects.toThrow();
    await expect(f.save.execute(credential, { revision: draft.revision, step: "personalDetails", personalDetails: { ...details, dateOfBirth: "2000-02-30" } })).rejects.toThrow();
    await expect(f.save.execute(credential, { revision: draft.revision, step: "addresses", presentAddress: { ...address, stateName: "Kerala" }, permanent: { sameAsPresentAddress: true } })).rejects.toThrow();
  });

  it("activates atomically, scrubs the draft, and prevents duplicate activation", async () => {
    const f = fixture();
    const { credential, current, input } = await f.prepare();
    expect(current.permanentAddress).not.toHaveProperty("residenceDuration");
    await expect(f.activation.execute(credential, { ...input, captchaToken: "invalid" })).rejects.toThrow();
    expect(f.counts()).toEqual({ users: 0, profiles: 0 });
    expect(await f.activation.execute(credential, input)).toEqual({ activated: true, loginRequired: true });
    expect(f.counts()).toEqual({ users: 1, profiles: 1 });
    expect(f.snapshot().draft).toMatchObject({ status: RegistrationDraftStatus.ACTIVATED, proposedEmail: null, proposedPhone: null });
    await expect(f.activation.execute(credential, input)).rejects.toThrow();
  });

  it("checks residence duration on either step without requiring a save order", async () => {
    const f = fixture();
    const { credential, draft } = await f.verifiedDraft();
    const saveAddress = (revision: number, years: number, months: number) => f.save.execute(credential, {
      revision, step: "addresses", presentAddress: { ...address, residenceDuration: { years, months } },
      permanent: { sameAsPresentAddress: true },
    });
    const saveBirthDate = (revision: number, dateOfBirth: string) => f.save.execute(credential, {
      revision, step: "personalDetails", personalDetails: { ...details, dateOfBirth, emergencyContactNumber: "98765-43210" },
    });
    const addressFirst = await saveAddress(draft.revision, 6, 0);
    await expect(saveBirthDate(addressFirst.revision, "2020-01-02")).rejects.toBeInstanceOf(ValidationError);
    const exactBirthday = await saveBirthDate(addressFirst.revision, "2020-01-01");
    expect(exactBirthday.personalDetails?.emergencyContactNumber).toBe(phone);
    await expect(saveAddress(exactBirthday.revision, 6, 1)).rejects.toBeInstanceOf(ValidationError);
    await expect(saveBirthDate(exactBirthday.revision, "2020-01-02")).rejects.toBeInstanceOf(ValidationError);
    expect((await f.get.execute(credential)).revision).toBe(exactBirthday.revision);
    const shortened = await saveAddress(exactBirthday.revision, 5, 11);
    await expect(saveBirthDate(shortened.revision, "2020-01-02")).resolves.toMatchObject({
      personalDetails: { dateOfBirth: "2020-01-02" },
    });
  });

  it("rejects a stored over-age residence duration at activation before creating records", async () => {
    const f = fixture();
    const { credential, input } = await f.prepare();
    const { presentAddress } = f.snapshot().draft ?? {};
    if (!presentAddress) throw new Error("Expected present address");
    f.replaceStoredSteps({ presentAddress: { ...presentAddress, residenceDuration: { years: 26, months: 0 } } });
    await expect(f.activation.execute(credential, input)).rejects.toBeInstanceOf(ValidationError);
    expect(f.counts()).toEqual({ users: 0, profiles: 0 });
  });

  it("persists revalidated contact normalization when activating a legacy-format draft", async () => {
    const f = fixture();
    const { credential, input } = await f.prepare();
    const { personalDetails } = f.snapshot().draft ?? {};
    if (!personalDetails) throw new Error("Expected personal details");
    f.replaceStoredSteps({ personalDetails: { ...personalDetails, emergencyContactNumber: "98765-43210" } });
    await expect(f.activation.execute(credential, input)).resolves.toEqual({ activated: true, loginRequired: true });
    expect(f.profileWrite).toHaveBeenCalledWith(expect.objectContaining({
      personalDetails: expect.objectContaining({ emergencyContactNumber: phone }),
    }));
  });

  it("rolls back account creation on profile failure and rejects CAPTCHA replay", async () => {
    const f = fixture();
    const { credential, input } = await f.prepare();
    f.profileWrite.mockImplementationOnce(() => { throw new Error("offline profile failure"); });
    await expect(f.activation.execute(credential, input)).rejects.toThrow("offline profile failure");
    expect(f.counts()).toEqual({ users: 0, profiles: 0 });
    expect((await f.get.execute(credential)).contactsVerified).toBe(true);
    await expect(f.activation.execute(credential, input)).rejects.toThrow("Registration verification failed");
  });

  it("maps a concurrent duplicate contact to a safe conflict and rolls back", async () => {
    const f = fixture();
    const { credential, input } = await f.prepare();
    f.profileWrite.mockImplementationOnce(() => { throw Object.assign(new Error("duplicate private identifier"), { code: 11000 }); });
    await expect(f.activation.execute(credential, input)).rejects.toThrow("Registration could not be completed with the current information");
    expect(f.counts()).toEqual({ users: 0, profiles: 0 });
  });
});
