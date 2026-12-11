export interface IPostOfficeResponseDTO {
  name: string;
  branchType: string | null;
  deliveryStatus: string | null;
  district: string;
  block: string | null;
  state: string;
  country: string;
  pincode: string;
}

export interface IPostalResponseDTO {
  pincode: string;
  postOffices: IPostOfficeResponseDTO[];
}