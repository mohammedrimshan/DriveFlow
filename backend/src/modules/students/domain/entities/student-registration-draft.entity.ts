import type {
  RegistrationDraftStatus,
  RegistrationSource,
} from "../../../../shared/constants/enums/index.js";
import type {
  IStudentAddress,
  IStudentPresentAddress,
} from "./student-address.entity.js";
import type { IStudentPersonalDetails } from "./student-personal-details.entity.js";

export type DraftRegistrationSource =
  | RegistrationSource.SELF
  | RegistrationSource.STAFF_ASSISTED;

export interface IRegistrationHandoff {
  tokenHash: string;
  issuedByUserId: string;
  issuedAt: Date;
  expiresAt: Date;
  consumedAt: Date | null;
}

export interface IVerifiedRegistrationContacts {
  sessionId: string;
  verifiedAt: Date;
  expiresAt: Date;
}

export interface IStudentRegistrationDraft {
  id: string;
  registrationSource: DraftRegistrationSource;
  createdByUserId: string | null;
  status: RegistrationDraftStatus;
  proposedEmail: string | null;
  proposedPhone: string | null;
  emailVerificationRevision: number;
  phoneVerificationRevision: number;
  verifiedContacts: IVerifiedRegistrationContacts | null;
  personalDetails: IStudentPersonalDetails | null;
  presentAddress: IStudentPresentAddress | null;
  permanentAddress: IStudentAddress | null;
  selectedVehicleClassIds: string[];
  handoffInformation: IRegistrationHandoff | null;
  activatedUserId: string | null;
  activatedAt: Date | null;
  revision: number;
  expiresAt: Date;
  purgeAt: Date;
  createdAt: Date;
  updatedAt: Date;
}
