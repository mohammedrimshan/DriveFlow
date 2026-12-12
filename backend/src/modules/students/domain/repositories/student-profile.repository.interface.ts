import type { IBaseRepository } from "../../../../shared/interfaces/base.repository.interface.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { IReviewEvent } from "../entities/review-event.entity.js";
import type {
  IStudentAddress,
  IStudentPresentAddress,
} from "../entities/student-address.entity.js";
import type { IStudentPersonalDetails } from "../entities/student-personal-details.entity.js";
import type { IStudentProfile } from "../entities/student-profile.entity.js";

export type CreateStudentProfileData = Omit<
  IStudentProfile,
  "id" | "createdAt" | "updatedAt"
>;

export type StudentRegistrationStep =
  | { step: "personalDetails"; personalDetails: IStudentPersonalDetails }
  | {
      step: "addresses";
      presentAddress: IStudentPresentAddress;
      permanentAddress: IStudentAddress;
    }
  | { step: "vehicleClasses"; selectedVehicleClassIds: string[] };

export type DirectStudentProfileChanges = Partial<
  Pick<
    IStudentPersonalDetails,
    "qualificationId" | "bloodGroup" | "landlineNumber" | "emergencyContactNumber"
  >
>;

export type ReviewedStudentProfileData = Pick<
  IStudentProfile,
  "personalDetails" | "presentAddress" | "permanentAddress" | "selectedVehicleClassIds"
>;

export interface IStudentProfileRepository
  extends IBaseRepository<IStudentProfile, CreateStudentProfileData> {
  create(data: CreateStudentProfileData, context?: ITransactionContext): Promise<IStudentProfile>;

  findById(id: string, context?: ITransactionContext): Promise<IStudentProfile | null>;

  findByUserId(userId: string, context?: ITransactionContext): Promise<IStudentProfile | null>;

  // Apply the complete step and its server-controlled progress flag in the same revision update.
  updateRegistrationStep(
    id: string,
    expectedRevision: number,
    step: StudentRegistrationStep,
    context: ITransactionContext,
  ): Promise<IStudentProfile | null>;

  updateDirectDetails(
    id: string,
    expectedRevision: number,
    changes: DirectStudentProfileChanges,
    context?: ITransactionContext,
  ): Promise<IStudentProfile | null>;

  applyReviewedChanges(
    id: string,
    expectedRevision: number,
    data: ReviewedStudentProfileData,
    context: ITransactionContext,
  ): Promise<IStudentProfile | null>;

  // Auth owns verification status. Persist review state and append the event with its Auth transition.
  startReview(
    id: string,
    expectedRevision: number,
    reviewerId: string,
    event: IReviewEvent,
    context: ITransactionContext,
  ): Promise<IStudentProfile | null>;

  reassignReviewer(
    id: string,
    expectedRevision: number,
    expectedReviewerId: string,
    reviewerId: string,
    event: IReviewEvent,
    context: ITransactionContext,
  ): Promise<IStudentProfile | null>;

  recordReviewDecision(
    id: string,
    expectedRevision: number,
    reviewerId: string,
    decision: { approved: true } | { approved: false; rejectionReason: string },
    event: IReviewEvent,
    context: ITransactionContext,
  ): Promise<IStudentProfile | null>;

  recordSubmission(
    id: string,
    expectedRevision: number,
    event: IReviewEvent,
    context: ITransactionContext,
  ): Promise<IStudentProfile | null>;
}
