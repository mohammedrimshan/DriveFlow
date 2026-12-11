export const LGD_API_CONFIG = {
  BASE_URL: "https://api.data.gov.in/resource",

  VILLAGES_RESOURCE_ID:
    "c967fe8f-69c4-42df-8afc-8a2c98057437",

  LOCAL_BODIES_RESOURCE_ID:
    "1a6c26ed-d67c-40ea-aa20-d38d35f341a5",

  PAGE_SIZE: 1000,
  TIMEOUT_MS: 60_000,
  MAX_RETRIES: 3,
  RETRY_DELAY_MS: 1000,
} as const;

export const LGD_DATASET_CONFIG = {
  RAW_DIRECTORY: "datasets/lgd/raw",
  PROCESSED_DIRECTORY: "datasets/lgd/processed",

  FILES: {
    STATES: "states.csv",
    DISTRICTS: "districts.csv",
    SUB_DISTRICTS: "sub-districts.csv",
    VILLAGES: "villages.json",
    LOCAL_BODIES: "local-bodies.json",
    VILLAGE_CATEGORIES: "village-categories-resaved.xlsx",
  },
} as const;

export const LGD_COUNTRY_CONFIG = {
  CODE: "IN",
  NAME: "India",
} as const;

export const LGD_INITIAL_STATE = {
  CODE: "32",
  NAME: "Kerala",
} as const;

export const LGD_CATEGORY_EXCEL_CONFIG = {
  WORKSHEET_NAME: "allVillagesofIndiaCategory",

  HEADER_ROW: 2,

  DATA_START_ROW: 3,

  COLUMNS: {
    SERIAL_NUMBER: 1,
    STATE_CODE: 2,
    STATE_NAME: 3,
    DISTRICT_CODE: 4,
    DISTRICT_NAME: 5,
    SUB_DISTRICT_CODE: 6,
    SUB_DISTRICT_NAME: 7,
    VILLAGE_CODE: 8,
    VILLAGE_NAME: 9,
    VILLAGE_CATEGORY: 10,
    LOCAL_BODY_CODE: 11,
    LOCAL_BODY_NAME: 12,
    LOCAL_BODY_TYPE_CODE: 13,
    LOCAL_BODY_TYPE_NAME: 14,
    CENSUS_2001_CODE: 15,
    CENSUS_2011_CODE: 16,
  },
} as const;