import { MasterDataType } from "../../../../shared/constants/enums/index.js";

import type { CreateMasterData } from "../../domain/repositories/master-data.repository.interface.js";

export const VEHICLE_CLASS_DATA: CreateMasterData[] = [
  {
    type: MasterDataType.VEHICLE_CLASS,
    code: "LMV",
    name: "Light Motor Vehicle",
    description: "Light motor vehicle licence category",
    sortOrder: 1,
    isActive: true,
  },
  {
    type: MasterDataType.VEHICLE_CLASS,
    code: "MCWG",
    name: "Motorcycle With Gear",
    description: "Motorcycle with gear licence category",
    sortOrder: 2,
    isActive: true,
  },
  {
    type: MasterDataType.VEHICLE_CLASS,
    code: "MCWOG",
    name: "Motorcycle Without Gear",
    description: "Motorcycle without gear licence category",
    sortOrder: 3,
    isActive: true,
  },
  {
    type: MasterDataType.VEHICLE_CLASS,
    code: "TRANS",
    name: "Heavy / Transport Vehicle",
    description: "Medium and heavy goods or passenger transport vehicles",
    sortOrder: 4,
    isActive: true,
  },
];