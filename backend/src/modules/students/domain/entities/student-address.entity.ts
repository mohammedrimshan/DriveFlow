import type {
  AddressMode,
  ResidenceType,
} from "../../../../shared/constants/enums/index.js";

export interface IBaseStudentAddress {
  countryId: string;
  residenceType: ResidenceType;
  addressLine1: string;
  addressLine2: string | null;
  addressLine3: string | null;
  pincode: string;
}

export interface IMasterDataAddress extends IBaseStudentAddress {
  mode: AddressMode.MASTER_DATA;
  stateId: string;
  districtId: string;
  subDistrictId: string;
  localityId: string;
}

export interface IManualAddress extends IBaseStudentAddress {
  mode: AddressMode.MANUAL;
  stateName: string;
  districtName: string;
  subDistrictName: string;
  localityName: string;
}

export type IStudentAddress = IMasterDataAddress | IManualAddress;

export interface IResidenceDuration {
  years: number;
  months: number;
}

export type IStudentPresentAddress = IStudentAddress & {
  residenceDuration: IResidenceDuration;
};
