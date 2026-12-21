import { createHash } from "node:crypto";
import { MOBILE_REGISTRATION_POLICY_VERSION, REGISTRATION_DRAFT_CONFIG } from "../../../../config/registration-draft.config.js";
import { REVISED_OTP_VERSIONS } from "../../../../config/otp.config.js";
import { ErrorCode, ErrorMessage, HttpStatusCode, OtpChannel, OtpPurpose, OtpStatus, OtpSubjectType,
  RegistrationDraftSessionScope, RegistrationDraftStatus, RegistrationSource } from "../../../../shared/constants/enums/index.js";
import { StudentPaymentStatus } from "../../../../shared/constants/enums/student-payment-status.enum.js";
import { AppError, UnauthorizedError, ValidationError } from "../../../../shared/errors/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { ITransactionManager } from "../../../../shared/interfaces/transaction-manager.interface.js";
import { normalizeIndianMobile } from "../../../../shared/validators/indian-mobile.validator.js";
import { passwordValidator } from "../../../../shared/validators/password.validator.js";
import type { IMobileStudentUserRepository } from "../../../auth/domain/repositories/user.repository.interface.js";
import type { IPasswordService } from "../../../auth/domain/services/password.service.interface.js";
import type { IRegistrationCourseRepository } from "../../../courses/domain/repositories/course-package.repository.interface.js";
import { normalizeCoursePackageId, validateCoursePagination, validateCourseVersion } from "../../../courses/domain/services/course-package-policy.js";
import type { CoursePackageSnapshotService } from "../../../courses/application/services/course-package-snapshot.service.js";
import { courseConflict, courseUnavailable } from "../../../courses/application/use-cases/course-package.use-cases.js";
import type { IVehicleClassReferenceRepository } from "../../../master-data/domain/repositories/vehicle-class-reference.repository.interface.js";
import type { IRevisedOtpChallengeRepository } from "../../../otp/domain/repositories/otp-challenge.repository.interface.js";
import type { IOtpSecurityService } from "../../../otp/domain/services/otp-security.service.interface.js";
import type { GenerateOtpUseCase } from "../../../otp/application/use-cases/generate-otp.use-case.js";
import type { ResendOtpUseCase } from "../../../otp/application/use-cases/resend-otp.use-case.js";
import type { VerifyOtpUseCase } from "../../../otp/application/use-cases/verify-otp.use-case.js";
import type { OtpProofConsumptionService } from "../../../otp/application/services/otp-proof-consumption.service.js";
import { normalizeTrustedOtpIp, resolveRevisedOtpOperation, type ResolveRevisedOtpAuthorization } from "../../../otp/application/services/otp-authorization.js";
import type { IRevisedOtpIssueDTO, IRevisedOtpResendDTO, IVerifyRevisedOtpDTO } from "../../../otp/application/dto/otp.dto.js";
import type { IStudentRegistrationDraft } from "../../domain/entities/student-registration-draft.entity.js";
import type { IRegistrationDraftSession } from "../../domain/entities/registration-draft-session.entity.js";
import type { IMobileRegistrationDraftRepository, MobileDraftCondition, MobileDraftMutation } from "../../domain/repositories/student-registration-draft.repository.interface.js";
import type { IMobileRegistrationSessionRepository } from "../../domain/repositories/registration-draft-session.repository.interface.js";
import type { IStudentProfileRepository } from "../../domain/repositories/student-profile.repository.interface.js";
import type { IRegistrationCredentialService } from "../../domain/services/registration-credential.service.interface.js";
import type { ICaptchaVerificationService } from "../../domain/services/captcha-verification.service.interface.js";
import type { IActivateSelfRegistrationDTO, SaveSelfRegistrationStepDTO } from "../dto/self-registration.dto.js";
import { currentRevision, registrationConflict } from "./self-registration-access.js";
import type { SelfRegistrationValidation } from "./self-registration-validation.js";

const unverified = RegistrationDraftSessionScope.MOBILE_VERIFICATION;
const verified = RegistrationDraftSessionScope.MOBILE_VERIFIED_REGISTRATION;
const labels = new Map([["LMV", "Light Motor Vehicle"], ["MCWG", "Motorcycle With Gear"],
  ["MCWOG", "Motorcycle Without Gear"], ["TRANS", "Heavy / Transport Vehicle"]]);

import { checkTrainingReferences } from "../../../courses/domain/services/course-financial-terms.js";

interface MobileAccess { draft: IStudentRegistrationDraft; session: IRegistrationDraftSession; phone: string }
interface Dependencies {
  admission?: import("./admission-registration.interface.js").IAdmissionRegistration;
  drafts: IMobileRegistrationDraftRepository;
  sessions: IMobileRegistrationSessionRepository;
  profiles: Pick<IStudentProfileRepository, "create">;
  users: IMobileStudentUserRepository;
  credentials: IRegistrationCredentialService;
  transactions: ITransactionManager;
  captcha: ICaptchaVerificationService;
  validation: SelfRegistrationValidation;
  passwords: IPasswordService;
  courses: IRegistrationCourseRepository;
  references: IVehicleClassReferenceRepository;
  snapshots: Pick<CoursePackageSnapshotService, "capture">;
  generate: Pick<GenerateOtpUseCase, "executeRevised">;
  resend: Pick<ResendOtpUseCase, "executeRevised">;
  verify: Pick<VerifyOtpUseCase, "executeRevised">;
  proofs: Pick<OtpProofConsumptionService, "consumeRevised">;
  challenges: Pick<IRevisedOtpChallengeRepository, "findRevisedByBinding" | "invalidateRevised">;
  otpSecurity: IOtpSecurityService;
}

function bind(access: MobileAccess, operation: "otp" | "activation"): string {
  return createHash("sha256").update(JSON.stringify(["mobile-registration:v2", operation, access.draft.id, access.session.id,
    access.draft.revision, access.draft.phoneVerificationRevision, access.session.credentialHash])).digest("base64url");
}

function draftDTO(access: MobileAccess) {
  const { draft, session, phone } = access;
  const mobileVerified = session.scope === verified;
  return { id: draft.id, revision: draft.revision, expiresAt: session.expiresAt, mobileVerified,
    ...(mobileVerified ? { phone, personalDetails: draft.personalDetails ? { ...draft.personalDetails, dateOfBirth: draft.personalDetails.dateOfBirth.toISOString().slice(0, 10) } : null,
      presentAddress: draft.presentAddress, permanentAddress: draft.permanentAddress,
      selectedCourse: draft.selectedCourse ? { id: draft.selectedCourse.id, version: draft.selectedCourse.version } : null,
      captchaBinding: bind(access, "activation") } : { captchaBinding: bind(access, "otp") }) };
}

function normalizedPhone(value: string): string {
  const phone = normalizeIndianMobile(value);
  if (!phone) throw new ValidationError(ErrorMessage.INVALID_REQUEST);
  return phone;
}
function condition(access: MobileAccess): MobileDraftCondition {
  return { id: access.draft.id, revision: access.draft.revision, phoneRevision: access.draft.phoneVerificationRevision, now: new Date() };
}
function ip(value: string): string {
  const normalized = normalizeTrustedOtpIp(value);
  if (!normalized) throw new ValidationError();
  return normalized;
}

export class MobileRegistrationService {
  constructor(private readonly deps: Dependencies) {}

  async load(credential: string, scope?: RegistrationDraftSessionScope, context?: ITransactionContext): Promise<MobileAccess> {
    let hash: string;
    try { hash = this.deps.credentials.hash(credential); } catch { throw new UnauthorizedError(); }
    const now = new Date();
    const session = await this.deps.sessions.findActiveByCredentialHash(hash, now, context);
    if (!session || session.revokedAt || !Number.isFinite(session.expiresAt.getTime()) || session.expiresAt <= now || (session.scope !== unverified && session.scope !== verified) ||
      (scope !== undefined && session.scope !== scope)) throw new UnauthorizedError();
    const draft = await this.deps.drafts.findMobileById(session.draftId, context);
    if (!draft || draft.policyVersion !== MOBILE_REGISTRATION_POLICY_VERSION || draft.status !== RegistrationDraftStatus.IN_PROGRESS ||
      draft.registrationSource !== RegistrationSource.SELF || draft.activatedUserId !== null || !Number.isFinite(draft.expiresAt.getTime()) || draft.expiresAt <= now || session.expiresAt > draft.expiresAt ||
      !draft.proposedPhone || normalizeIndianMobile(draft.proposedPhone) !== draft.proposedPhone ||
      typeof draft.authorizationFence !== "number" || !Number.isSafeInteger(draft.authorizationFence) || draft.authorizationFence < 0 ||
      !Number.isSafeInteger(draft.revision) || draft.revision < 1 || !Number.isSafeInteger(draft.phoneVerificationRevision) || draft.phoneVerificationRevision < 0) throw new UnauthorizedError();
    const grant = draft.verifiedMobile;
    if (session.scope === verified ? (!grant || grant.sessionId !== session.id || grant.phone !== draft.proposedPhone ||
      grant.phoneRevision !== draft.phoneVerificationRevision || !Number.isFinite(grant.verifiedAt.getTime()) || grant.verifiedAt > now || grant.expiresAt <= now ||
      grant.expiresAt.getTime() !== session.expiresAt.getTime()) : grant !== null) throw new UnauthorizedError();
    return { draft, session, phone: draft.proposedPhone };
  }

  private async lock(access: MobileAccess, context: ITransactionContext) {
    if (!await this.deps.sessions.touchActive(access.session, new Date(), context) ||
      !await this.deps.drafts.fenceMobile(condition(access), context)) throw registrationConflict();
  }

  private async mutate(access: MobileAccess, mutation: MobileDraftMutation, context: ITransactionContext) {
    const result = await this.deps.drafts.mutateMobile(condition(access), mutation, context);
    if (!result) throw registrationConflict();
    return result;
  }

  async start(phone: string) {
    const normalized = normalizedPhone(phone);
    const issued = this.deps.credentials.generate();
    const now = Date.now();
    const expiresAt = new Date(now + REGISTRATION_DRAFT_CONFIG.DRAFT_VALIDITY_MS);
    return this.deps.transactions.execute(async (context) => {
      const draft = await this.deps.drafts.createMobile(normalized, expiresAt, context);
      const session = await this.deps.sessions.create({ draftId: draft.id, scope: unverified, credentialHash: issued.credentialHash,
        expiresAt: new Date(now + REGISTRATION_DRAFT_CONFIG.DRAFT_SESSION_VALIDITY_MS), revokedAt: null, lastUsedAt: null }, context);
      return { credential: issued.credential, draft: draftDTO({ draft, session, phone: normalized }) };
    });
  }

  async get(credential: string) { return draftDTO(await this.load(credential)); }

  private authorize(credential: string, revision: number, clientIp: string, scope: RegistrationDraftSessionScope = unverified): ResolveRevisedOtpAuthorization {
    return async (context) => {
      const access = await this.load(credential, scope, context);
      currentRevision(access.draft, revision);
      await this.lock(access, context);
      return { policyVersion: REVISED_OTP_VERSIONS.POLICY, bindingVersion: REVISED_OTP_VERSIONS.BINDING,
        purpose: OtpPurpose.STUDENT_REGISTRATION, channel: OtpChannel.SMS, subjectType: OtpSubjectType.REGISTRATION_DRAFT,
        subjectId: access.draft.id, destination: access.phone, sessionId: access.session.id, accountId: null, securityVersion: null,
        operationBindingRevision: access.draft.phoneVerificationRevision, authorizationExpiresAt: access.session.expiresAt, clientIp: ip(clientIp) };
    };
  }

  private async captcha(access: MobileAccess, token: string, operation: "otp" | "activation", clientIp: string) {
    const result = await this.deps.captcha.verify({ token, action: operation === "otp" ? "student_registration_otp" : "student_registration_activation",
      expectedBinding: bind(access, operation), remoteIp: ip(clientIp) });
    if (!result.verified) {
      if (result.reason === "unavailable") throw new AppError(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE, HttpStatusCode.SERVICE_UNAVAILABLE, ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE);
      throw new ValidationError(ErrorMessage.REGISTRATION_CAPTCHA_INVALID);
    }
  }

  async issue(credential: string, input: IRevisedOtpIssueDTO & { revision: number; captchaToken: string }, clientIp: string) {
    const access = await this.load(credential, unverified);
    currentRevision(access.draft, input.revision);
    await this.captcha(access, input.captchaToken, "otp", clientIp);
    return this.deps.generate.executeRevised({ requestId: input.requestId }, this.authorize(credential, input.revision, clientIp));
  }

  async resend(credential: string, input: IRevisedOtpResendDTO & { revision: number; captchaToken: string }, clientIp: string) {
    const access = await this.load(credential, unverified);
    currentRevision(access.draft, input.revision);
    await this.captcha(access, input.captchaToken, "otp", clientIp);
    return this.deps.resend.executeRevised({ challengeId: input.challengeId, generation: input.generation, requestId: input.requestId },
      this.authorize(credential, input.revision, clientIp));
  }

  async verify(credential: string, input: IVerifyRevisedOtpDTO & { revision: number }, clientIp: string) {
    const authorization = this.authorize(credential, input.revision, clientIp);
    await this.deps.verify.executeRevised({ challengeId: input.challengeId, generation: input.generation, otp: input.otp }, authorization);
    const replacement = this.deps.credentials.generate();
    return this.deps.transactions.execute(async (context) => {
      const access = await this.load(credential, unverified, context);
      currentRevision(access.draft, input.revision);
      await this.deps.proofs.consumeRevised({ challengeId: input.challengeId, generation: input.generation }, authorization, context);
      const now = new Date();
      const session = await this.deps.sessions.elevateMobile(access.session, replacement.credentialHash, now, context);
      if (!session) throw registrationConflict();
      const draft = await this.mutate(access, { action: "verify", grant: { sessionId: session.id, phone: access.phone,
        phoneRevision: access.draft.phoneVerificationRevision, verifiedAt: now, expiresAt: session.expiresAt } }, context);
      return { credential: replacement.credential, draft: draftDTO({ ...access, draft, session }) };
    });
  }

  private async invalidate(access: MobileAccess, credential: string, clientIp: string, context: ITransactionContext) {
    const operation = await resolveRevisedOtpOperation(this.authorize(credential, access.draft.revision, clientIp, access.session.scope), this.deps.otpSecurity, context);
    const challenge = await this.deps.challenges.findRevisedByBinding(operation, context);
    if (challenge && challenge.status !== OtpStatus.CONSUMED && challenge.status !== OtpStatus.INVALIDATED &&
      !await this.deps.challenges.invalidateRevised({ ...operation, id: challenge.id, expectedGeneration: challenge.generation,
        expectedRevision: challenge.revision, now: new Date() }, context)) throw registrationConflict();
  }

  async restart(credential: string, revision: number, phone: string, clientIp: string) {
    const normalized = normalizedPhone(phone);
    const replacement = this.deps.credentials.generate();
    return this.deps.transactions.execute(async (context) => {
      const access = await this.load(credential, undefined, context);
      currentRevision(access.draft, revision);
      if (normalized === access.phone) throw new ValidationError();
      await this.invalidate(access, credential, clientIp, context);
      const draft = await this.mutate(access, { action: "restart", phone: normalized }, context);
      await this.deps.sessions.revokeAllByDraftId(draft.id, new Date(), context);
      const session = await this.deps.sessions.create({ draftId: draft.id, scope: unverified, credentialHash: replacement.credentialHash,
        expiresAt: access.session.expiresAt, revokedAt: null, lastUsedAt: null }, context);
      return { credential: replacement.credential, draft: draftDTO({ draft, session, phone: normalized }) };
    });
  }

  async save(credential: string, input: Exclude<SaveSelfRegistrationStepDTO, { step: "vehicleClasses" }>) {
    return this.deps.transactions.execute(async (context) => {
      const access = await this.load(credential, verified, context);
      currentRevision(access.draft, input.revision);
      await this.lock(access, context);
      const step = await this.deps.validation.prepare(input, access.draft, context);
      if (step.step === "vehicleClasses") throw new ValidationError();
      const draft = await this.mutate(access, { action: "save", step }, context);
      return draftDTO({ ...access, draft });
    });
  }

  async listCourses(credential: string, page?: number, limit?: number) {
    await this.load(credential, verified);
    const refs = await this.deps.references.listActiveVehicleClasses();
    const controlled = new Map<string, string>();
    for (const ref of refs) {
      const label = labels.get(ref.code);
      if (label !== undefined) controlled.set(ref.id, label);
    }
    const result = await this.deps.courses.listRegistrationChoices([...controlled.keys()], validateCoursePagination(page, limit), new Map(refs.map((ref) => [ref.id, ref.code])));
    return { items: result.items.map((course) => ({ id: course.id, version: course.version, includesTheory: course.includesTheory,
      vehicleClasses: course.vehicleClassIds.map((id) => {
        const label = controlled.get(id);
        if (label === undefined) throw courseUnavailable();
        return { id, label };
      }) })),
      page: result.page, limit: result.limit, total: result.total, totalPages: result.totalPages };
  }

  async select(credential: string, revision: number, id: string, version: number) {
    const selected = { id: normalizeCoursePackageId(id), version: validateCourseVersion(version) };
    return this.deps.transactions.execute(async (context) => {
      const access = await this.load(credential, verified, context);
      currentRevision(access.draft, revision);
      await this.lock(access, context);
      const course = await this.deps.courses.findById(selected.id, context);
      if (!course || !course.isActive || Boolean(course.financialTerms) !== Boolean(this.deps.admission)) throw courseUnavailable();
      if (course.version !== selected.version) throw courseConflict();
      // Authoritative references participate in the same transaction, as at submission.
      try {
        const references = await this.deps.references.fenceActiveVehicleClasses(course.vehicleClassIds, context);
        if (references.some((reference) => !labels.has(reference.code))) throw courseUnavailable();
        if (course.financialTerms) checkTrainingReferences(course.financialTerms, references.map((reference) => reference.code));
      }
      catch (error) { if (error instanceof ValidationError) throw courseUnavailable(); throw error; }
      const draft = await this.mutate(access, { action: "select", course: selected }, context);
      return draftDTO({ ...access, draft });
    });
  }

  async submit(credential: string, input: IActivateSelfRegistrationDTO, clientIp: string) {
    if (!passwordValidator.safeParse(input.password).success || input.password !== input.passwordConfirmation) throw new ValidationError();
    const access = await this.load(credential, verified);
    currentRevision(access.draft, input.revision);
    const expectedBinding = bind(access, "activation");
    await this.captcha(access, input.captchaToken, "activation", clientIp);
    const passwordHash = await this.deps.passwords.hash(input.password);
    try {
      return await this.deps.transactions.execute(async (context) => {
        const current = await this.load(credential, verified, context);
        currentRevision(current.draft, input.revision);
        if (bind(current, "activation") !== expectedBinding) throw registrationConflict();
        const { personalDetails, presentAddress, permanentAddress, selectedCourse } = current.draft;
        if (!personalDetails || !presentAddress || !permanentAddress || !selectedCourse) throw new ValidationError(ErrorMessage.PROFILE_INCOMPLETE);
        await this.invalidate(current, credential, clientIp, context);
        const snapshot = await this.deps.snapshots.capture(selectedCourse.id, selectedCourse.version, context);
        if (Boolean(snapshot.financialTerms) !== Boolean(this.deps.admission)) throw courseUnavailable();
        if (snapshot.vehicleClasses.some((reference) => !labels.has(reference.code))) throw courseUnavailable();
        const details = await this.deps.validation.revalidate({ personalDetails, presentAddress, permanentAddress,
          selectedVehicleClassIds: snapshot.vehicleClasses.map((ref) => ref.id) }, context);
        if (await this.deps.users.findByVerifiedStudentPhone(current.phone, context)) throw registrationConflict();
        const user = await this.deps.users.createVerifiedMobileStudent({ phone: current.phone, passwordHash }, context);
        const profile = await this.deps.profiles.create({ ...details, userId: user.id, originatingDraftId: current.draft.id, courseSnapshot: snapshot,
          payment: { status: this.deps.admission ? StudentPaymentStatus.UNPAID : StudentPaymentStatus.PENDING, confirmedByUserId: null, confirmedAt: null },
          registrationSource: RegistrationSource.SELF, registeredBy: null, revision: 1,
          registrationProgress: { personalDetailsCompleted: true, addressDetailsCompleted: true, vehicleClassesCompleted: true },
          reviewInformation: { submittedAt: new Date(), assignedReviewerId: null, reviewStartedAt: null, reviewedByUserId: null,
            reviewedAt: null, reviewedRevision: null, rejectionReason: null, history: [] } }, context);
        if (this.deps.admission) await this.deps.admission.initialize(profile.id, user.id, snapshot, context);
        const now = new Date();
        await this.mutate(current, { action: "finalize", userId: user.id, purgeAt: new Date(now.getTime() + REGISTRATION_DRAFT_CONFIG.ACTIVATED_METADATA_RETENTION_MS) }, context);
        await this.deps.sessions.revokeAllByDraftId(current.draft.id, now, context);
        return { activated: true as const, loginRequired: true as const };
      });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) throw registrationConflict();
      throw error;
    }
  }
}
