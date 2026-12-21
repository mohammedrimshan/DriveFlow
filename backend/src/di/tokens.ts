const transactionManagerToken = Symbol("MongoTransactionManager");

export const DI_TOKENS = {
  TRANSACTION_MANAGER: transactionManagerToken,
  ADMISSIONS: { SERVICE: Symbol("AdmissionService"), PAYMENTS: Symbol("PaymentService") },
  COURSES: {
    REPOSITORY: Symbol("CoursePackageRepository"),
    SNAPSHOT: Symbol("CoursePackageSnapshotService"),
    CREATE: Symbol("CreateCoursePackageUseCase"),
    UPDATE: Symbol("UpdateCoursePackageUseCase"),
    GET: Symbol("GetCoursePackageUseCase"),
    LIST: Symbol("ListCoursePackagesUseCase"),
    ACTIVATE: Symbol("ActivateCoursePackageUseCase"),
    DEACTIVATE: Symbol("DeactivateCoursePackageUseCase"),
    SELECTABLE: Symbol("ListSelectableCoursePackagesUseCase"),
    CONTROLLER: Symbol("CoursePackageController"),
  },
  OTP: {
    CHALLENGE_REPOSITORY: Symbol("OtpChallengeRepository"),
    RATE_LIMIT_REPOSITORY: Symbol("OtpRateLimitRepository"),
    SECURITY: Symbol("OtpSecurityService"),
    SMS: Symbol("SmsService"),
    EMAIL: Symbol("EmailOtpService"),
    RATE_LIMITS: Symbol("OtpRateLimits"),
    ISSUER: Symbol("OtpIssuer"),
    PROOFS: Symbol("OtpProofConsumptionService"),
    GENERATE: Symbol("GenerateOtpUseCase"),
    RESEND: Symbol("ResendOtpUseCase"),
    VERIFY: Symbol("VerifyOtpUseCase"),
  },
  STUDENTS: {
    MOBILE_REGISTRATION: Symbol("MobileRegistrationService"),
    DRAFT_REPOSITORY: Symbol("StudentRegistrationDraftRepository"),
    SESSION_REPOSITORY: Symbol("RegistrationDraftSessionRepository"),
    PROFILE_REPOSITORY: Symbol("StudentProfileRepository"),
    CREDENTIALS: Symbol("RegistrationCredentialService"),
    CAPTCHA: Symbol("CaptchaVerificationService"),
    ACCESS: Symbol("SelfRegistrationAccessService"),
    VALIDATION: Symbol("SelfRegistrationValidation"),
    CREATE: Symbol("CreateSelfRegistrationDraftUseCase"),
    GET: Symbol("GetSelfRegistrationDraftUseCase"),
    CONTACT_OTP: Symbol("SelfRegistrationOtpUseCase"),
    SAVE: Symbol("SaveSelfRegistrationStepUseCase"),
    ACTIVATE: Symbol("ActivateSelfRegistrationUseCase"),
  },
  AUTH: {
    USER_REPOSITORY: Symbol("UserRepository"),

    SESSION_REPOSITORY: Symbol("SessionRepository"),

    PASSWORD_SERVICE: Symbol("PasswordService"),

    TOKEN_SERVICE: Symbol("TokenService"),

    TRANSACTION_MANAGER: transactionManagerToken,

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
  VEHICLE_CLASS_REFERENCE_REPOSITORY: Symbol("VehicleClassReferenceRepository"),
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
