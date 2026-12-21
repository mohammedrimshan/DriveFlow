import rateLimit from "express-rate-limit";

import type { Options } from "express-rate-limit";

import { RATE_LIMIT_CONFIG } from "../config/rate-limit.config.js";

import {
  HttpStatusCode,
  ErrorMessage,
  ErrorCode,
} from "../shared/constants/enums/index.js";

import {
  sendErrorResponse,
} from "../shared/responses/index.js";

const createRateLimiter = (
  config: Partial<Options>,
  message: ErrorMessage,
) => {
  return rateLimit({
    ...config,

    standardHeaders: "draft-8",

    legacyHeaders: false,

    handler: (_req, res) => {
      sendErrorResponse(
        res,
        HttpStatusCode.TOO_MANY_REQUESTS,
        message,
        ErrorCode.RATE_LIMIT_EXCEEDED,
      );
    },
  });
};

export const receiptUploadRateLimiter = createRateLimiter(
  { ...RATE_LIMIT_CONFIG.RECEIPT_UPLOAD, identifier: "receipt-upload" },
  ErrorMessage.TOO_MANY_REQUESTS,
);

// General API rate limiter
export const generalRateLimiter = createRateLimiter(
  {
    ...RATE_LIMIT_CONFIG.GENERAL,
    identifier: "general-api",
  },
  ErrorMessage.TOO_MANY_REQUESTS,
);

// Admin login rate limiter
export const loginRateLimiter = createRateLimiter(
  {
    ...RATE_LIMIT_CONFIG.LOGIN,
    identifier: "admin-login",
    skipSuccessfulRequests: true,
  },
  ErrorMessage.TOO_MANY_LOGIN_ATTEMPTS,
);

// OTP generation rate limiter
export const otpGenerationRateLimiter = createRateLimiter(
  {
    ...RATE_LIMIT_CONFIG.OTP_GENERATION,
    identifier: "otp-generation",
  },
  ErrorMessage.TOO_MANY_OTP_REQUESTS,
);

// OTP verification rate limiter
export const otpVerificationRateLimiter = createRateLimiter(
  {
    ...RATE_LIMIT_CONFIG.OTP_VERIFICATION,
    identifier: "otp-verification",
  },
  ErrorMessage.TOO_MANY_OTP_ATTEMPTS,
);