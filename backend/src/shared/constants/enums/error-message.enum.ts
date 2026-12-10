export enum ErrorMessage {
  INTERNAL_SERVER_ERROR = "Something went wrong",

  VALIDATION_FAILED = "Validation failed",
  INVALID_REQUEST = "Invalid request",

  INVALID_CREDENTIALS = "Invalid email or password",
  UNAUTHORIZED = "Authentication required",
  FORBIDDEN = "You do not have permission to perform this action",

  RESOURCE_NOT_FOUND = "Requested resource not found",
  STUDENT_NOT_FOUND = "Student not found",
  COURSE_NOT_FOUND = "Course not found",
  DOCUMENT_NOT_FOUND = "Document not found",

  PHONE_ALREADY_EXISTS = "Phone number is already registered",
  STUDENT_ALREADY_EXISTS = "Student already exists",

  INVALID_OTP = "Invalid OTP",
  OTP_EXPIRED = "OTP has expired",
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

}