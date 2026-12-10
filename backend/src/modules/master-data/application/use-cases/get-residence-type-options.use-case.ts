import { ResidenceType } from "../../../../shared/constants/enums/index.js";

import type { IDropdownOptionDTO } from "../dto/dropdown-option.dto.js";

export class GetResidenceTypeOptionsUseCase {
  execute(): IDropdownOptionDTO<ResidenceType>[] {
    return [
      {
        value: ResidenceType.VILLAGE,
        label: "Village",
      },
      {
        value: ResidenceType.TOWN,
        label: "Town",
      },
    ];
  }
}