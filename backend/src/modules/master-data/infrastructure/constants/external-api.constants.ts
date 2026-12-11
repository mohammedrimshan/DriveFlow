export const COUNTRY_API_CONFIG = {
  URL: "https://api.first.org/data/v1/countries?limit=300",
  TIMEOUT_MS: 10_000,
} as const;

export const POSTAL_API_CONFIG = {
  BASE_URL: "https://api.postalpincode.in/pincode",
  TIMEOUT_MS: 10_000,
  CACHE_TTL_MS: 24 * 60 * 60 * 1000,
  MAX_CACHE_ENTRIES: 1_000,
} as const;