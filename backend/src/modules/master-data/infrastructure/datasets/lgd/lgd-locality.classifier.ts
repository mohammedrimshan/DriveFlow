import { LocationType } from "../../../../../shared/constants/enums/index.js";

import { LgdVillageCategory } from "../../constants/lgd-village-category.enum.js";

import type {
  ILgdVillageCategoryRecord,
} from "./lgd.types.js";

export class LgdLocalityClassifier {
  classify(
    category: LgdVillageCategory
  ): Array<LocationType.VILLAGE | LocationType.TOWN> {
    switch (category) {
      case LgdVillageCategory.RURAL:
        return [LocationType.VILLAGE];

      case LgdVillageCategory.URBAN:
        return [LocationType.TOWN];

      case LgdVillageCategory.BOTH:
        return [
          LocationType.VILLAGE,
          LocationType.TOWN,
        ];

      case LgdVillageCategory.UNMAPPED:
        return [];

      default:
        throw new Error(
          `Unsupported LGD village category: ${category}`
        );
    }
  }

  classifyRecord(
    record: ILgdVillageCategoryRecord
  ): Array<LocationType.VILLAGE | LocationType.TOWN> {
    return this.classify(record.category);
  }
}