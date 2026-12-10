import { BloodGroup } from "../../../../shared/constants/enums/index.js";

import type { IDropdownOptionDTO } from "../dto/dropdown-option.dto.js";

export class GetBloodGroupOptionsUseCase {
  execute(): IDropdownOptionDTO<BloodGroup>[] {
    return [
      {
        value: BloodGroup.A_POSITIVE,
        label: "A+",
      },
      {
        value: BloodGroup.A_NEGATIVE,
        label: "A-",
      },
      {
        value: BloodGroup.B_POSITIVE,
        label: "B+",
      },
      {
        value: BloodGroup.B_NEGATIVE,
        label: "B-",
      },
      {
        value: BloodGroup.AB_POSITIVE,
        label: "AB+",
      },
      {
        value: BloodGroup.AB_NEGATIVE,
        label: "AB-",
      },
      {
        value: BloodGroup.O_POSITIVE,
        label: "O+",
      },
      {
        value: BloodGroup.O_NEGATIVE,
        label: "O-",
      },
      {
        value: BloodGroup.UNKNOWN,
        label: "Unknown",
      },
    ];
  }
}