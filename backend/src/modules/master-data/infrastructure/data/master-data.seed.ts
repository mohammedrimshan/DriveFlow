import type { CreateMasterData } from "../../domain/repositories/master-data.repository.interface.js";

import { QUALIFICATION_DATA } from "./qualification.data.js";

import { VEHICLE_CLASS_DATA } from "./vehicle-class.data.js";

export const MASTER_DATA_SEED: CreateMasterData[] = [
  ...QUALIFICATION_DATA,
  ...VEHICLE_CLASS_DATA,
];