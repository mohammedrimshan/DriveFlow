export enum ErrorMessage {
  INTERNAL_SERVER_ERROR = "Something went wrong",

  VALIDATION_FAILED = "Validation failed",
  INVALID_REQUEST = "Invalid request",

  INVALID_CREDENTIALS = "Invalid credentials",
  UNAUTHORIZED = "Authentication required",
  FORBIDDEN = "You do not have permission to perform this action",

  RESOURCE_NOT_FOUND = "Requested resource not found",
  STUDENT_NOT_FOUND = "Student not found",
  COURSE_NOT_FOUND = "Course not found",
  COURSE_PACKAGE_NOT_FOUND = "Course package not found",
  COURSE_PACKAGE_VERSION_CONFLICT = "Course package has changed. Please select it again.",
  COURSE_PACKAGE_UNAVAILABLE = "Course package is currently unavailable",
  DOCUMENT_NOT_FOUND = "Document not found",

  PHONE_ALREADY_EXISTS = "Phone number is already registered",
  STUDENT_ALREADY_EXISTS = "Student already exists",

  INVALID_OTP = "Invalid OTP",
  OTP_EXPIRED = "OTP has expired",
  OTP_CONFLICT = "OTP state changed. Please retry.",
  OTP_NOT_VERIFIED = "Phone number verification is required",

  INVALID_DOCUMENT = "Invalid document",
  DOCUMENT_UPLOAD_FAILED = "Document upload failed",

  INSUFFICIENT_PAYMENT = "Invalid payment amount",
  PAYMENT_NOT_FOUND = "Payment not found",

  COURSE_INACTIVE = "This course is currently unavailable",

  TOO_MANY_REQUESTS = "Too many requests. Please try again later",

  RESOURCE_ALREADY_EXISTS = "Resource already exists",

  ROUTE_NOT_FOUND = "Requested route not found",

  INVALID_ID = "Invalid resource ID",

  FILE_TOO_LARGE = "File size exceeds the allowed limit",

  UNEXPECTED_FILE = "Unexpected file uploaded",

  FILE_UPLOAD_FAILED = "File upload failed",

  INVALID_JSON = "Invalid JSON request body",

  TOO_MANY_LOGIN_ATTEMPTS =
  "Too many login attempts. Please try again later",

  TOO_MANY_OTP_REQUESTS =
  "Too many OTP requests. Please try again later",

  TOO_MANY_OTP_ATTEMPTS =
  "Too many OTP verification attempts. Please try again later",

  DATABASE_UNAVAILABLE = "Database is unavailable",

  USER_NOT_FOUND = "User not found",

  EMAIL_ALREADY_EXISTS = "Email already exists",

  ACCOUNT_BLOCKED = "Your account has been blocked",

  PROFILE_INCOMPLETE = "Please complete your profile",
  REGISTRATION_CONFLICT = "Registration could not be completed with the current information",
  REGISTRATION_CAPTCHA_INVALID = "Registration verification failed",

  PROFILE_NOT_APPROVED = "Your profile has not been approved",

  PROFILE_ALREADY_APPROVED = "Profile is already approved",

  PROFILE_ALREADY_SUBMITTED = "Profile is already submitted",

  INVALID_VERIFICATION_STATUS = "Invalid verification status transition",

  ACCESS_TOKEN_REQUIRED = "Access token is required",

  REFRESH_TOKEN_REQUIRED = "Refresh token is required",

  INVALID_ACCESS_TOKEN = "Invalid access token",

  INVALID_REFRESH_TOKEN = "Invalid refresh token",

  ACCESS_TOKEN_EXPIRED = "Access token has expired",

  REFRESH_TOKEN_EXPIRED = "Refresh token has expired",

  SESSION_EXPIRED = "Session has expired",

  SESSION_REVOKED = "Session has been revoked",

  INVALID_CURRENT_PASSWORD = "Current password is incorrect",

  PASSWORD_REUSE_NOT_ALLOWED = "New password must be different from current password",

  INVALID_CSRF_TOKEN = "Invalid CSRF token",

  PASSWORD_TOO_LONG = "Password must not exceed 72 bytes",

  PASSWORD_TOO_SHORT = "Password does not meet the minimum length requirement",

  INVALID_EMAIL = "Invalid email address",

  SESSION_NOT_FOUND = "Session not found",

  PASSWORD_UPDATE_CONFLICT = "Password has changed. Please try again",

  CSRF_ORIGIN_REQUIRED = "Request origin is required",

CSRF_ORIGIN_NOT_ALLOWED = "Request origin is not allowed",

EMAIL_REQUIRED = "Email is required",

PASSWORD_REQUIRED = "Password is required",

CURRENT_PASSWORD_REQUIRED = "Current password is required",

NEW_PASSWORD_REQUIRED = "New password is required",

INVALID_FIELD_TYPE = "Invalid field type",

UNEXPECTED_FIELDS = "Request contains unexpected fields",

SUPER_ADMIN_CREDENTIALS_REQUIRED = "Super Admin email and password are required",
USER_EMAIL_INDEX_REQUIRED = "The approved unique user email index is required",

SUPER_ADMIN_EMAIL_CONFLICT = "Configured Super Admin email belongs to another user role",

SUPER_ADMIN_SEED_FAILED = "Failed to seed Super Admin account",

SUPER_ADMIN_NOT_FOUND = "Super Admin account not found",

SUPER_ADMIN_PASSWORD_RESET_FAILED = "Failed to reset Super Admin password",

// Master Data
MASTER_DATA_NOT_FOUND = "Master data option not found",
MASTER_DATA_ALREADY_EXISTS = "Master data option already exists",
MASTER_DATA_INACTIVE = "Master data option is inactive",
INVALID_MASTER_DATA_TYPE = "Invalid master data type",
INVALID_MASTER_DATA_CODE = "Invalid master data code",
INVALID_SORT_ORDER = "Invalid sort order",

// Geographical Data
LOCATION_NOT_FOUND = "Location not found",
INVALID_LOCATION_TYPE = "Invalid location type",
INVALID_LOCATION_HIERARCHY = "Invalid geographical hierarchy",
INVALID_COUNTRY_CODE = "Invalid country code",
INVALID_PINCODE = "Invalid PIN code",
PINCODE_NOT_FOUND = "PIN code not found",

// External Services
EXTERNAL_SERVICE_UNAVAILABLE = "External service is temporarily unavailable",
INVALID_EXTERNAL_RESPONSE = "Invalid response from external service",
}
