import type {
  ProfileChangeField,
  ProfileChangeRequestStatus,
  ProfileChangeRequestType,
} from "../../../../shared/constants/enums/index.js";
import type { IReviewEvent } from "./review-event.entity.js";
import type {
  IStudentAddress,
  IStudentPresentAddress,
} from "./student-address.entity.js";
import type { IStudentPersonalDetails } from "./student-personal-details.entity.js";

export interface ProfileChangeFieldValueMap {
  [ProfileChangeField.FIRST_NAME]: IStudentPersonalDetails["firstName"];
  [ProfileChangeField.MIDDLE_NAME]: IStudentPersonalDetails["middleName"];
  [ProfileChangeField.LAST_NAME]: IStudentPersonalDetails["lastName"];
  [ProfileChangeField.RELATIONSHIP_TYPE]: IStudentPersonalDetails["relationshipType"];
  [ProfileChangeField.RELATED_PERSON_NAME]: IStudentPersonalDetails["relatedPersonName"];
  [ProfileChangeField.GENDER]: IStudentPersonalDetails["gender"];
  [ProfileChangeField.DATE_OF_BIRTH]: IStudentPersonalDetails["dateOfBirth"];
  [ProfileChangeField.PLACE_OF_BIRTH]: IStudentPersonalDetails["placeOfBirth"];
  [ProfileChangeField.COUNTRY_OF_BIRTH]: IStudentPersonalDetails["countryOfBirthId"];
  [ProfileChangeField.IDENTIFICATION_MARK_1]: IStudentPersonalDetails["identificationMark1"];
  [ProfileChangeField.IDENTIFICATION_MARK_2]: IStudentPersonalDetails["identificationMark2"];
  [ProfileChangeField.PRESENT_ADDRESS]: IStudentPresentAddress;
  [ProfileChangeField.PERMANENT_ADDRESS]: IStudentAddress;
  [ProfileChangeField.VEHICLE_CLASSES]: string[];
}

export type IProfileFieldChange = {
  [Field in ProfileChangeField]: {
    field: Field;
    previousValue: ProfileChangeFieldValueMap[Field];
    proposedValue: ProfileChangeFieldValueMap[Field];
  };
}[ProfileChangeField];

export interface IContactReplacement {
  previousValue: string | null;
  proposedValue: string;
  baseSecurityVersion: number;
}

interface IProfileChangeRequestBase {
  id: string;
  studentProfileId: string;
  requestedByUserId: string;
  status: ProfileChangeRequestStatus;
  baseProfileRevision: number;
  reason: string;
  assignedReviewerId: string | null;
  reviewStartedAt: Date | null;
  reviewedByUserId: string | null;
  reviewedAt: Date | null;
  reviewReason: string | null;
  authorizedAt: Date | null;
  confirmationExpiresAt: Date | null;
  submittedAt: Date;
  appliedAt: Date | null;
  cancelledAt: Date | null;
  reviewHistory: readonly IReviewEvent[];
  createdAt: Date;
  updatedAt: Date;
}

export type IProfileChangeRequest = IProfileChangeRequestBase & (
  | {
      requestType: ProfileChangeRequestType.PROFILE_DETAILS;
      changes: readonly IProfileFieldChange[];
      contactReplacement: null;
    }
  | {
      requestType:
        | ProfileChangeRequestType.PHONE_REPLACEMENT
        | ProfileChangeRequestType.EMAIL_REPLACEMENT;
      changes: readonly [];
      contactReplacement: IContactReplacement;
    }
);
