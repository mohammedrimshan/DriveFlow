import type {
  RegistrationDraftStatus,
  RegistrationSource,
} from "../../../../shared/constants/enums/index.js";
import type {
  IStudentAddress,
  IStudentPresentAddress,
} from "./student-address.entity.js";
import type { IStudentPersonalDetails } from "./student-personal-details.entity.js";
import type { MOBILE_REGISTRATION_POLICY_VERSION } from "../../../../config/registration-draft.config.js";

export interface IVerifiedRegistrationMobile extends IVerifiedRegistrationContacts {
  phoneRevision: number;
  phone: string;
}

export interface ISelectedCourse {
  id: string;
  version: number;
}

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
  policyVersion?: typeof MOBILE_REGISTRATION_POLICY_VERSION;
  authorizationFence?: number;
  verifiedMobile?: IVerifiedRegistrationMobile | null;
  selectedCourse?: ISelectedCourse | null;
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
