import type { IPostalDetails } from "../../domain/entities/postal-details.entity.js";

import type { IPostalResponseDTO } from "../dto/postal-response.dto.js";

export class PostalResponseMapper {
  static toResponseDTO(
    entity: IPostalDetails,
  ): IPostalResponseDTO {
    return {
      pincode: entity.pincode,
      postOffices: entity.postOffices.map(
        (postOffice) => ({
          name: postOffice.name,
          branchType: postOffice.branchType,
          deliveryStatus: postOffice.deliveryStatus,
          district: postOffice.district,
          block: postOffice.block,
          state: postOffice.state,
          country: postOffice.country,
          pincode: postOffice.pincode,
        }),
      ),
    };
  }
}