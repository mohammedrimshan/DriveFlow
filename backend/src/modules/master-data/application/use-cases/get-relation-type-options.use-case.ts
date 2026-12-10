import { RelationType } from "../../../../shared/constants/enums/index.js";

import type { IDropdownOptionDTO } from "../dto/dropdown-option.dto.js";

export class GetRelationTypeOptionsUseCase {
  execute(): IDropdownOptionDTO<RelationType>[] {
    return [
      {
        value: RelationType.FATHER,
        label: "Father",
      },
      {
        value: RelationType.MOTHER,
        label: "Mother",
      },
      {
        value: RelationType.HUSBAND,
        label: "Husband",
      },
      {
        value: RelationType.WIFE,
        label: "Wife",
      },
      {
        value: RelationType.GUARDIAN,
        label: "Guardian",
      },
    ];
  }
}