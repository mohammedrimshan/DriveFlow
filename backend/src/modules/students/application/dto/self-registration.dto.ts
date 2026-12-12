import type { IStudentAddress, IStudentPresentAddress } from "../../domain/entities/student-address.entity.js";
import type { IStudentPersonalDetails } from "../../domain/entities/student-personal-details.entity.js";

export interface ICreateSelfRegistrationDTO { email: string; phone: string }

export interface IVerifyRegistrationContactsDTO {
  revision: number;
  email: { challengeId: string; otp?: string };
  sms: { challengeId: string; otp?: string };
}

export type SaveSelfRegistrationStepDTO = { revision: number } & (
  | { step: "personalDetails"; personalDetails: Omit<IStudentPersonalDetails, "dateOfBirth"> & { dateOfBirth: string } }
  | {
      step: "addresses";
      presentAddress: IStudentPresentAddress;
      permanent: { sameAsPresentAddress: true } | { sameAsPresentAddress: false; address: IStudentAddress };
    }
  | { step: "vehicleClasses"; selectedVehicleClassIds: string[] }
);

export interface IActivateSelfRegistrationDTO {
  revision: number;
  password: string;
  passwordConfirmation: string;
  captchaToken: string;
}
