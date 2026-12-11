import type { LocationType } from "../../../../../shared/constants/enums/index.js";
import type { LgdVillageCategory } from "../../constants/lgd-village-category.enum.js";
// Raw CSV records

export interface ILgdStateRecord {
  state_code: string;
  state_name_english: string;
  state_name_local: string;
  state_census2011_code: string;
  state_or_ut: "S" | "U";
  last_updated: string;
}

export interface ILgdDistrictRecord {
  state_code: string;
  state_name_english: string;
  state_name_local: string;
  state_census2011_code: string;
  district_code: string;
  district_name_english: string;
  district_name_local: string;
  district_census2011_code: string;
}

export interface ILgdSubDistrictRecord
  extends ILgdDistrictRecord {
  subdistrict_code: string;
  subdistrict_name_english: string;
  subdistrict_name_local: string;
  subdistrict_census2011_code: string;
  last_updated: string;
}

// Raw LGD Village API record

export interface ILgdVillageRecord {
  villageCode: string;
  villageNameEnglish: string;
  villageNameLocal: string;
  villageCensus2011Code: string;

  subdistrictCode: string;
  subdistrictNameEnglish: string;
  subdistrictNameLocal: string;
  subdistrictCensus2011Code: string;

  districtCode: string;
  districtNameEnglish: string;
  districtNameLocal: string;
  districtCensus2011Code: string;

  stateCode: string;
  stateNameEnglish: string;
  stateNameLocal: string;
  stateCensus2011Code: string;

  data_gov_update_date: string;
}

// Paginated LGD API response

export interface ILgdApiResponse<T> {
  status: "ok";
  total: number;
  count: number;
  offset: number;
  limit: number;
  records: T[];
}

// Parent geographical datasets

export interface ILgdParentDataset {
  states: ILgdStateRecord[];
  districts: ILgdDistrictRecord[];
  subDistricts: ILgdSubDistrictRecord[];
}

// State-specific geographical dataset

export interface ILgdStateDataset {
  state: ILgdStateRecord;
  districts: ILgdDistrictRecord[];
  subDistricts: ILgdSubDistrictRecord[];
  villages: ILgdVillageRecord[];
}

// Normalized geographical location

export interface ILgdNormalizedLocation {
  type: LocationType;
  code: string;
  name: string;
  parentCode: string;
  parentType: LocationType;
  source: "LGD";
}

// Dataset statistics

export interface ILgdDatasetStatistics {
  states: number;
  districts: number;
  subDistricts: number;
  villages: number;
  towns: number;
  total: number;
}

export interface ILgdProcessedDataset {
  stateCode: string;
  stateName: string;
  generatedAt: string;
  statistics: ILgdDatasetStatistics;
  locations: ILgdNormalizedLocation[];
}

export interface ILgdVillageCategoryRecord {
  stateCode: string;
  stateName: string;

  districtCode: string;
  districtName: string;

  subDistrictCode: string;
  subDistrictName: string;

  villageCode: string;
  villageName: string;

  category: LgdVillageCategory;
}

// Classification dataset statistics

export interface ILgdCategoryStatistics {
  totalRows: number;
  uniqueRecords: number;
  duplicateRows: number;

  rural: number;
  urban: number;
  both: number;
  unmapped: number;
}

// Parsed classification dataset

export interface ILgdCategoryDataset {
  records: Map<string, ILgdVillageCategoryRecord>;
  statistics: ILgdCategoryStatistics;
}