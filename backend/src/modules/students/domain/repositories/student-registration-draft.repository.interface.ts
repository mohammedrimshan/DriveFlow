import type { OtpChannel, RegistrationDraftStatus } from "../../../../shared/constants/enums/index.js";
import type { IBaseRepository } from "../../../../shared/interfaces/base.repository.interface.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { StudentRegistrationStep } from "./student-profile.repository.interface.js";
import type {
  IRegistrationHandoff,
  IStudentRegistrationDraft,
  ISelectedCourse,
  IVerifiedRegistrationMobile,
} from "../entities/student-registration-draft.entity.js";

export type MobileDraftCondition = { id: string; revision: number; phoneRevision: number; now: Date };
export type MobileDraftMutation =
  | { action: "verify"; grant: IVerifiedRegistrationMobile }
  | { action: "restart"; phone: string }
  | { action: "save"; step: Exclude<StudentRegistrationStep, { step: "vehicleClasses" }> }
  | { action: "select"; course: ISelectedCourse }
  | { action: "finalize"; userId: string; purgeAt: Date };

export interface IMobileRegistrationDraftRepository {
  createMobile(phone: string, expiresAt: Date, context: ITransactionContext): Promise<IStudentRegistrationDraft>;
  findMobileById(id: string, context?: ITransactionContext): Promise<IStudentRegistrationDraft | null>;
  fenceMobile(condition: MobileDraftCondition, context: ITransactionContext): Promise<boolean>;
  mutateMobile(condition: MobileDraftCondition, mutation: MobileDraftMutation, context: ITransactionContext): Promise<IStudentRegistrationDraft | null>;
}

export type CreateStudentRegistrationDraftData = Omit<
  IStudentRegistrationDraft,
  "id" | "createdAt" | "updatedAt" | "verifiedContacts" | "emailVerificationRevision" | "phoneVerificationRevision"
>;

type OpenDraftStatus =
  | RegistrationDraftStatus.IN_PROGRESS
  | RegistrationDraftStatus.AWAITING_STUDENT;

interface IOpenDraftCondition {
  id: string;
  expectedRevision: number;
  expectedStatus: OpenDraftStatus;
  now: Date;
  registrationSessionId?: string;
}

interface ISelfRegistrationContactBinding {
  email: string;
  phone: string;
  emailVerificationRevision: number;
  phoneVerificationRevision: number;
}

export interface IStudentRegistrationDraftRepository
  extends IBaseRepository<IStudentRegistrationDraft, CreateStudentRegistrationDraftData> {
  create(
    data: CreateStudentRegistrationDraftData,
    context?: ITransactionContext,
  ): Promise<IStudentRegistrationDraft>;

  findById(id: string, context?: ITransactionContext): Promise<IStudentRegistrationDraft | null>;

  findByIdAndCreator(
    id: string,
    createdByUserId: string,
    context?: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null>;

  findByHandoffHash(
    tokenHash: string,
    context?: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null>;

  updateRegistrationStep(
    condition: IOpenDraftCondition,
    step: StudentRegistrationStep,
    context?: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null>;

  updateProposedPhone(
    condition: IOpenDraftCondition,
    proposedPhone: string,
    context?: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null>;

  updateProposedContact(
    condition: IOpenDraftCondition,
    channel: OtpChannel,
    normalizedDestination: string,
    context: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null>;

  // Call in the same transaction as both proof consumptions and credential rotation.
  authorizeVerifiedContacts(
    condition: IOpenDraftCondition,
    binding: ISelfRegistrationContactBinding,
    sessionId: string,
    expiresAt: Date,
    context: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null>;

  // Call after validating CAPTCHA and the active restricted session, inside activation transaction.
  activateVerifiedSelfRegistration(
    condition: IOpenDraftCondition & { registrationSessionId: string },
    binding: ISelfRegistrationContactBinding,
    userId: string,
    purgeAt: Date,
    context: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null>;

  // Issue or reissue before secure claim only.
  issueHandoff(
    condition: IOpenDraftCondition,
    handoff: Omit<IRegistrationHandoff, "consumedAt">,
    context?: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null>;

  // Match the token hash and require an unexpired, unconsumed handoff.
  consumeHandoff(
    condition: IOpenDraftCondition & { expectedStatus: RegistrationDraftStatus.AWAITING_STUDENT },
    tokenHash: string,
    context: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null>;

  // Activate and remove redundant personal data in the same write.
  activate(
    condition: IOpenDraftCondition,
    userId: string,
    purgeAt: Date,
    context: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null>;

  cancel(
    condition: IOpenDraftCondition,
    context: ITransactionContext,
  ): Promise<IStudentRegistrationDraft | null>;
}
