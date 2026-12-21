import { randomUUID } from "node:crypto";
import { AccountStatus, UserRole, VerificationStatus, ErrorMessage } from "../../../../shared/constants/enums/index.js";
import { ConflictError, ForbiddenError, ValidationError, NotFoundError } from "../../../../shared/errors/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { ITransactionManager } from "../../../../shared/interfaces/transaction-manager.interface.js";
import type { AdmissionActor, AdmissionIdentity, IAdmissionIdentityRepository } from "../../../auth/domain/repositories/admission-identity.repository.interface.js";
import type { IAdmissionProfileRepository } from "../../../students/domain/repositories/admission-profile.repository.interface.js";
import type { IAdmissionRegistration } from "../../../students/application/services/admission-registration.interface.js";
import type { ICoursePackageSnapshot } from "../../../courses/domain/entities/course-package-snapshot.entity.js";
import { checkTrainingReferences, validateFinancialTerms } from "../../../courses/domain/services/course-financial-terms.js";
import type { INotificationOutbox, NotificationEventType } from "../../../notifications/domain/notification-event.js";
import type { Admission, AdmissionEvent } from "../../domain/entities/admission.entity.js";
import type { IAdmissionRepository } from "../../domain/repositories/admission.repository.interface.js";
import { financialSummary } from "../../../payments/domain/services/payment-eligibility.js";

export const STAFF_ROLES = [UserRole.STAFF, UserRole.SUPER_ADMIN] as const;
function reason(value: string) { if (!value.trim() || value.length > 1000) throw new ValidationError(); return value.trim(); }

export class AdmissionService implements IAdmissionRegistration {
  constructor(private readonly repository: IAdmissionRepository, private readonly identities: IAdmissionIdentityRepository,
    private readonly profiles: IAdmissionProfileRepository, private readonly events: INotificationOutbox,
    private readonly transactions: ITransactionManager, private readonly documentApprovalAllowed: boolean) {}

  async initialize(studentId: string, userId: string, snapshot: ICoursePackageSnapshot, context: ITransactionContext) {
    const terms = validateFinancialTerms(snapshot.financialTerms, snapshot.amountMinor);
    checkTrainingReferences(terms, snapshot.vehicleClasses.map((ref) => ref.code));
    await this.repository.create({ _id: randomUUID(), studentId, userId, totalMinor: snapshot.amountMinor, terms, termsConfiguredBy: null,
      termsConfiguredAt: null, termsReason: null, paidMinor: 0, revision: 1, reviewedBy: null, reviewedAt: null,
      approvedBy: null, approvedAt: null, rejectionReason: null, history: [], createdAt: new Date() }, context);
  }

  authorize(actor: AdmissionActor, context: ITransactionContext, adminOnly = false) {
    return this.identities.authorize(actor, adminOnly ? [UserRole.SUPER_ADMIN] : STAFF_ROLES, context);
  }

  async load(id: string, context?: ITransactionContext) {
    const admission = await this.repository.find(id, context);
    if (!admission) throw new NotFoundError();
    const student = await this.identities.find(admission.userId, context);
    if (!student || student.role !== UserRole.STUDENT) throw new ConflictError();
    const profile = await this.profiles.findByUserId(student.id, context);
    if (!profile || profile.id !== admission.studentId) throw new ConflictError();
    return { admission, student };
  }

  async emit(type: NotificationEventType, admission: Admission, now: Date, context: ITransactionContext) {
    await this.events.append({ _id: `${admission._id}:${admission.revision}:${type}`, type, admissionId: admission._id,
      userId: admission.userId, occurredAt: now, revision: admission.revision, audience: "STUDENT_AND_AUTHORIZED_STAFF" }, context);
  }

  async maybeActivate(next: Admission, student: AdmissionIdentity, actorId: string, now: Date, context: ITransactionContext): Promise<Admission> {
    if (student.verificationStatus === VerificationStatus.APPROVED || !next.reviewedAt || !next.terms || next.paidMinor === null || next.paidMinor < next.terms.minimumAdvanceMinor) return next;
    if (!this.documentApprovalAllowed || student.accountStatus !== AccountStatus.ACTIVE || student.verificationStatus !== VerificationStatus.UNDER_REVIEW) throw new ForbiddenError();
    await this.identities.transition(student, VerificationStatus.APPROVED, context);
    await this.profiles.recordAdmissionEvent(next.studentId, "APPROVED", actorId, null, now, context);
    const approved = { ...next, approvedBy: actorId, approvedAt: now, history: [...next.history,
      { action: "APPROVED" as const, actorId, at: now, reason: null, revision: next.revision }] };
    await this.emit("ADMISSION_APPROVED", approved, now, context);
    return approved;
  }

  async review(id: string, revision: number, actor: AdmissionActor, action: "start" | "review" | "reject" | "reopen", rejectionReason?: string) {
    return this.transactions.execute(async (context) => {
      await this.authorize(actor, context, action === "reopen");
      const { admission, student } = await this.load(id, context);
      if (admission.revision !== revision || student.accountStatus !== AccountStatus.ACTIVE || student.verificationStatus === VerificationStatus.APPROVED) throw new ConflictError();
      const now = new Date();
      const valid = student.verificationStatus === VerificationStatus.PENDING || student.verificationStatus === VerificationStatus.UNDER_REVIEW;
      if (action === "reopen" ? student.verificationStatus !== VerificationStatus.REJECTED : !valid) throw new ConflictError();
      const next: Admission = { ...admission, revision: revision + 1 };
      const event: AdmissionEvent = { action: action === "start" ? "REVIEW_STARTED" : action === "review" ? "REVIEW_PASSED" : action === "reject" ? "REJECTED" : "REOPENED",
        actorId: actor.userId, at: now, reason: action === "review" || action === "start" ? null : reason(rejectionReason ?? ""), revision: next.revision };
      next.history = [...admission.history, event];
      if (action === "start") {
        if (student.verificationStatus !== VerificationStatus.PENDING) throw new ConflictError();
        await this.identities.transition(student, VerificationStatus.UNDER_REVIEW, context);
        await this.profiles.recordAdmissionEvent(next.studentId, "REVIEW_STARTED", actor.userId, null, now, context);
        await this.repository.replace(admission, next, context);
        return this.dto(next, VerificationStatus.UNDER_REVIEW, false);
      }
      if (action === "review") {
        if (admission.reviewedAt || !admission.terms || admission.paidMinor === null || !this.documentApprovalAllowed) throw new ConflictError();
        const profile = await this.profiles.findByUserId(student.id, context);
        if (!profile?.personalDetails || !profile.presentAddress || !profile.permanentAddress || !profile.selectedVehicleClassIds.length || !profile.registrationProgress.personalDetailsCompleted || !profile.registrationProgress.addressDetailsCompleted || !profile.registrationProgress.vehicleClassesCompleted) throw new ValidationError(ErrorMessage.PROFILE_INCOMPLETE);
        next.reviewedAt = now; next.reviewedBy = actor.userId;
        if (student.verificationStatus === VerificationStatus.PENDING) await this.identities.transition(student, VerificationStatus.UNDER_REVIEW, context);
        await this.profiles.recordAdmissionEvent(next.studentId, "REVIEW_PASSED", actor.userId, null, now, context);
        const final = await this.maybeActivate(next, { ...student, verificationStatus: VerificationStatus.UNDER_REVIEW }, actor.userId, now, context);
        await this.repository.replace(admission, final, context);
        return this.dto(final, final.approvedAt ? VerificationStatus.APPROVED : VerificationStatus.UNDER_REVIEW, false);
      }
      next.reviewedAt = null; next.reviewedBy = null; next.rejectionReason = action === "reject" ? event.reason : null;
      const status = action === "reject" ? VerificationStatus.REJECTED : VerificationStatus.PENDING;
      await this.identities.transition(student, status, context);
      await this.profiles.recordAdmissionEvent(next.studentId, action === "reject" ? "REJECTED" : "REOPENED", actor.userId, event.reason, now, context);
      await this.repository.replace(admission, next, context);
      await this.emit(action === "reject" ? "ADMISSION_REJECTED" : "ADMISSION_REOPENED", next, now, context);
      return this.dto(next, status, false);
    });
  }

  async configureLegacy(userId: string, supplied: unknown, explanation: string, actor: AdmissionActor) {
    return this.transactions.execute(async (context) => {
      await this.authorize(actor, context, true);
      const student = await this.identities.find(userId, context);
      const profile = await this.profiles.findByUserId(userId, context);
      if (!student || student.role !== UserRole.STUDENT || !profile) throw new NotFoundError();
      const historic = await this.profiles.historicalTerms(profile.id, context);
      if (!historic || historic.snapshot.financialTerms || await this.repository.findByUser(userId, context)) throw new ConflictError();
      const terms = validateFinancialTerms(supplied, historic.snapshot.amountMinor);
      checkTrainingReferences(terms, historic.snapshot.vehicleClasses.map((ref) => ref.code));
      await this.identities.fenceStudent(student, context);
      const now = new Date();
      const admission: Admission = { _id: randomUUID(), studentId: profile.id, userId,
        totalMinor: historic.snapshot.amountMinor, terms, termsConfiguredBy: actor.userId, termsConfiguredAt: now, termsReason: reason(explanation),
        // Historic flags cannot establish actual payments. Explicit reconciliation is required.
        paidMinor: null,
        revision: 1, reviewedBy: null, reviewedAt: null, approvedBy: null, approvedAt: null, rejectionReason: profile.reviewInformation?.rejectionReason ?? null,
        history: [{ action: "TERMS_CONFIGURED", actorId: actor.userId, at: now, reason: reason(explanation), revision: 1 }], createdAt: now };
      await this.repository.create(admission, context);
      return this.dto(admission, student.verificationStatus, false);
    });
  }

  async own(userId: string) {
    const student = await this.identities.find(userId);
    if (!student || student.role !== UserRole.STUDENT || student.accountStatus !== AccountStatus.ACTIVE) throw new ForbiddenError();
    const admission = await this.repository.findByUser(userId);
    if (!admission) {
      const profile = await this.profiles.findByUserId(userId);
      return { verificationStatus: student.verificationStatus, rejectionReason: profile?.reviewInformation?.rejectionReason ?? null, financialStateKnown: false,
        approvalOrigin: student.verificationStatus === VerificationStatus.APPROVED ? "HISTORICAL" : null, attendanceProgressKnown: false, classEligible: false, drivingTestEligible: false };
    }
    return this.dto(admission, student.verificationStatus, false);
  }

  async detail(id: string) {
    const { admission, student } = await this.load(id);
    const profile = await this.profiles.findByUserId(student.id);
    return { ...this.dto(admission, student.verificationStatus, true), profile };
  }

  async list(page: number, limit: number) {
    const rows = await this.repository.list(page, limit);
    const items = [];
    for (const admission of rows) {
      const student = await this.identities.find(admission.userId);
      if (!student) throw new ConflictError();
      items.push(this.dto(admission, student.verificationStatus, false));
    }
    return { items, page, limit };
  }

  private dto(admission: Admission, verificationStatus: VerificationStatus, includeAudit: boolean) {
    const financial = financialSummary(admission.totalMinor, admission.terms, admission.paidMinor);
    return { id: admission._id, studentId: admission.studentId, verificationStatus, revision: admission.revision,
      reviewedAt: admission.reviewedAt, approvedAt: admission.approvedAt, rejectionReason: admission.rejectionReason,
      approvalOrigin: verificationStatus === VerificationStatus.APPROVED ? (admission.approvedAt ? "REVISED" : "HISTORICAL") : null,
      attendanceProgressKnown: false,
      installments: admission.terms?.installments ?? [], ...financial,
      classEligible: verificationStatus === VerificationStatus.APPROVED && financial.classEligible,
      eligibilityBasis: "ADVANCE_ONLY" as const,
      drivingTestEligible: verificationStatus === VerificationStatus.APPROVED && financial.drivingTestEligible,
      ...(includeAudit ? { history: admission.history, reviewedBy: admission.reviewedBy, approvedBy: admission.approvedBy } : {}) };
  }
}
