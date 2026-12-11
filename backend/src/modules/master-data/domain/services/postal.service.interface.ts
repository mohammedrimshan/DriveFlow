import type { IPostalDetails } from "../entities/postal-details.entity.js";

export interface IPostalService {
  lookupPincode(
    pincode: string,
  ): Promise<IPostalDetails | null>;
}