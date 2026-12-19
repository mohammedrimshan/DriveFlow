import type {
  BloodGroup,
  Gender,
  RelationType,
} from "../../../../shared/constants/enums/index.js";

export interface IStudentPersonalDetails {
  firstName: string;
  middleName: string | null;
  lastName: string | null;
  relationshipType: RelationType;
  relatedPersonName: string;
  gender: Gender;
  dateOfBirth: Date;
  placeOfBirth: string | null;
  countryOfBirthId: string;
  qualificationId: string;
  bloodGroup: BloodGroup;
  landlineNumber: string | null;
  emergencyContactNumber: string | null;
  identificationMark1: string | null;
  identificationMark2: string | null;
}
