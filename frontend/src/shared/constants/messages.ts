export const VALIDATION = {
  identifierRequired: "Enter your email or mobile number.",
  identifierInvalid: "Enter a valid email or 10-digit Indian mobile number.",
  passwordTooLong: "Password must be 72 bytes or fewer.",
  passwordRequired: "Enter your password.",
} as const;

export const LOGIN_MESSAGES = {
  invalidCredentials: "Invalid email, mobile number or password.",
  blocked: "Your account is blocked. Please contact the driving school.",
  rateLimited: "Too many sign-in attempts. Please wait and try again.",
  unavailable: "Sign-in is temporarily unavailable. Please try again.",
  identityFailed: "Sign-in could not confirm your account. Please sign in again.",
  sessionChanged: "Your session changed. Please sign in again.",
} as const;

export const AUTH_NAVIGATION_MESSAGES = {
  signIn: "Sign In",
  dashboard: "Dashboard",
} as const;

export const SESSION_MESSAGES = {
  coordinationFailed: "Secure session coordination is unavailable. Reload in a supported browser with site storage enabled.",
  interrupted: "Your previous session operation could not be confirmed. Please sign in again.",
  initializing: "Checking your session…",
  transitioning: "Updating your session…",
  retryRestore: "Try Again",
  retryLogout: "Retry Sign Out",
  retrySignIn: "Sign In Again",
  signingOut: "Signing out…",
  restoreFailed: "Could not check your session. Please try again.",
  logoutFailed: "Sign-out could not be confirmed. Please try signing out again.",
  signedOut: "You have been signed out.",
} as const;

export const API_ERROR_MESSAGES = {
  authCoordination: "Secure session coordination is unavailable or an authentication operation was interrupted.",
  http: "The API could not complete the request.",
  network: "Could not reach the API. Try again.",
  timeout: "The API took too long to respond. Try again.",
  cancelled: "The request was cancelled.",
  configuration: "The API configuration or request destination is invalid.",
  unexpected: "An unexpected API error occurred.",
  malformedResponse: "The API returned an invalid response.",
  sessionChanged: "The account session changed before the request could complete.",
} as const;
