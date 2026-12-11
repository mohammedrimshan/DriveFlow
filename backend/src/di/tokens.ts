export const DI_TOKENS = {
  AUTH: {
    USER_REPOSITORY: Symbol("UserRepository"),

    SESSION_REPOSITORY: Symbol("SessionRepository"),

    PASSWORD_SERVICE: Symbol("PasswordService"),

    TOKEN_SERVICE: Symbol("TokenService"),

    REGISTER_ACCOUNT_USE_CASE: Symbol("RegisterAccountUseCase"),

    REGISTER_STAFF_USE_CASE: Symbol("RegisterStaffUseCase"),

    REGISTER_STUDENT_USE_CASE: Symbol("RegisterStudentUseCase"),

    LOGIN_USE_CASE: Symbol("LoginUseCase"),

    LOGOUT_USE_CASE: Symbol("LogoutUseCase"),

    REFRESH_TOKEN_USE_CASE: Symbol("RefreshTokenUseCase"),

    GET_CURRENT_USER_USE_CASE: Symbol("GetCurrentUserUseCase"),

    CHANGE_PASSWORD_USE_CASE: Symbol("ChangePasswordUseCase"),
  },
  MASTER_DATA: {
  // Repositories
  MASTER_DATA_REPOSITORY: Symbol("MasterDataRepository"),
  LOCATION_REPOSITORY: Symbol("LocationRepository"),

  // External services
  COUNTRY_SERVICE: Symbol("CountryService"),
  POSTAL_SERVICE: Symbol("PostalService"),

  // Static dropdown use cases
  GET_GENDER_OPTIONS_USE_CASE: Symbol("GetGenderOptionsUseCase"),
  GET_BLOOD_GROUP_OPTIONS_USE_CASE: Symbol("GetBloodGroupOptionsUseCase"),
  GET_RELATION_TYPE_OPTIONS_USE_CASE: Symbol("GetRelationTypeOptionsUseCase"),
  GET_RESIDENCE_TYPE_OPTIONS_USE_CASE: Symbol("GetResidenceTypeOptionsUseCase"),

  // Dynamic retrieval use cases
  GET_MASTER_DATA_BY_TYPE_USE_CASE: Symbol("GetMasterDataByTypeUseCase"),
  GET_MASTER_DATA_LIST_USE_CASE: Symbol("GetMasterDataListUseCase"),

  // Management use cases
  CREATE_MASTER_DATA_USE_CASE: Symbol("CreateMasterDataUseCase"),
  UPDATE_MASTER_DATA_USE_CASE: Symbol("UpdateMasterDataUseCase"),
  UPDATE_MASTER_DATA_STATUS_USE_CASE: Symbol("UpdateMasterDataStatusUseCase"),

  // Geographical and postal use cases
  GET_COUNTRIES_USE_CASE: Symbol("GetCountriesUseCase"),
  GET_LOCATIONS_BY_PARENT_USE_CASE: Symbol("GetLocationsByParentUseCase"),
  LOOKUP_PINCODE_USE_CASE: Symbol("LookupPincodeUseCase"),
},

} as const;