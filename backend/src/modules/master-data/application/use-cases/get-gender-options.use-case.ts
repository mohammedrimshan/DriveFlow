import { Gender } from "../../../../shared/constants/enums/index.js";

import type { IDropdownOptionDTO } from "../dto/dropdown-option.dto.js";

export class GetGenderOptionsUseCase {
  execute(): IDropdownOptionDTO<Gender>[] {
    return [
      {
        value: Gender.MALE,
        label: "Male",
      },
      {
        value: Gender.FEMALE,
        label: "Female",
      },
      {
        value: Gender.TRANSGENDER,
        label: "Transgender",
      },
    ];
  }
}