import type { RegistrationSource } from "../../../../shared/constants/enums/index.js";
import type { IReviewEvent } from "./review-event.entity.js";
import type {
  IStudentAddress,
  IStudentPresentAddress,
} from "./student-address.entity.js";
import type { IStudentPersonalDetails } from "./student-personal-details.entity.js";
import type { ICoursePackageSnapshot } from "../../../courses/domain/entities/course-package-snapshot.entity.js";
import type { StudentPaymentStatus } from "../../../../shared/constants/enums/student-payment-status.enum.js";

export interface IRegistrationProgress {
  personalDetailsCompleted: boolean;
  addressDetailsCompleted: boolean;
  vehicleClassesCompleted: boolean;
}

export interface IStudentReviewInformation {
  submittedAt: Date;
  assignedReviewerId: string | null;
  reviewStartedAt: Date | null;
  reviewedByUserId: string | null;
  reviewedAt: Date | null;
  reviewedRevision: number | null;
  rejectionReason: string | null;
  history: readonly IReviewEvent[];
}

export interface IStudentProfile {
  originatingDraftId?: string;
  courseSnapshot?: ICoursePackageSnapshot;
  payment?: { status: StudentPaymentStatus; confirmedByUserId: string | null; confirmedAt: Date | null };
  id: string;
  userId: string;
  registrationSource: RegistrationSource;
  registeredBy: string | null;
  personalDetails: IStudentPersonalDetails | null;
  presentAddress: IStudentPresentAddress | null;
  permanentAddress: IStudentAddress | null;
  selectedVehicleClassIds: string[];
  registrationProgress: IRegistrationProgress;
  reviewInformation: IStudentReviewInformation | null;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}
