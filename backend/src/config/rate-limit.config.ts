const ONE_MINUTE = 60 * 1000;

export const RATE_LIMIT_CONFIG = {
  RECEIPT_UPLOAD: { windowMs: 15 * ONE_MINUTE, limit: 20 },
  GENERAL: {
    windowMs: 15 * ONE_MINUTE,
    limit: 200,
  },

  LOGIN: {
    windowMs: 15 * ONE_MINUTE,
    limit: 5,
  },

  OTP_GENERATION: {
    windowMs: 10 * ONE_MINUTE,
    limit: 5,
  },

  OTP_VERIFICATION: {
    windowMs: 10 * ONE_MINUTE,
    limit: 10,
  },
} as const;