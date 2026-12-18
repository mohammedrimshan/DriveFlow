export const VALIDATION = {
  identifierRequired: "Enter your email or mobile number.",
  identifierInvalid: "Enter a valid email or 10-digit Indian mobile number.",
  passwordTooLong: "Password must be 72 bytes or fewer.",
  passwordRequired: "Enter your password.",
} as const;

export const LOGIN_UNAVAILABLE = "Sign-in is not available yet.";

export const API_ERROR_MESSAGES = {
  http: "The API could not complete the request.",
  network: "Could not reach the API. Try again.",
  timeout: "The API took too long to respond. Try again.",
  cancelled: "The request was cancelled.",
  configuration: "The API configuration or request destination is invalid.",
  unexpected: "An unexpected API error occurred.",
  malformedResponse: "The API returned an invalid response.",
  sessionChanged: "The account session changed before the request could complete.",
} as const;
