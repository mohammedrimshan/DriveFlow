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
}