const ONE_SECOND = 1000;
const ONE_MINUTE = 60 * ONE_SECOND;
const ONE_HOUR = 60 * ONE_MINUTE;
const MAX_RESENDS = 4;
const MAX_DAILY_SENDS = 20;

// Persisted challenge lifecycle version and cryptographic binding version are independent.
// Historical challenges have no policyVersion and use the existing v2 binding format.
export const REVISED_OTP_VERSIONS = {
  POLICY: 2,
  BINDING: 3,
} as const;

export const OTP_CONFIG = {
  LENGTH: 6,
  VALIDITY_MS: 5 * ONE_MINUTE,
  PROOF_VALIDITY_MS: 10 * ONE_MINUTE,
  RESEND_COOLDOWN_MS: ONE_MINUTE,
  MAX_RESENDS,
  MAX_SENDS_PER_CYCLE: MAX_RESENDS + 1,
  MAX_INCORRECT_ATTEMPTS_PER_CHALLENGE: 5,
  // Existing generic bucket ceiling (including historical delivery paths and shared scopes).
  MAX_HOURLY_SENDS_PER_DESTINATION: 10,
  // The revised SMS policy must apply this additional ceiling to the canonical phone,
  // sharing the bucket across all three revised purposes. Enforcement follows in 7.3A.2–4.
  MAX_HOURLY_SENDS_PER_PHONE: 5,
  HOURLY_SEND_WINDOW_MS: ONE_HOUR,
  MAX_DAILY_SENDS_PER_DESTINATION: MAX_DAILY_SENDS,
  DAILY_SEND_WINDOW_MS: 24 * ONE_HOUR,
  MAX_AGGREGATE_INCORRECT_ATTEMPTS: 10,
  AGGREGATE_INCORRECT_ATTEMPTS_WINDOW_MS: 30 * ONE_MINUTE,
  RECOVERY_PERIOD_MS: 30 * ONE_MINUTE,
  METADATA_RETENTION_MS: 24 * ONE_HOUR,
  PENDING_DELIVERY_TIMEOUT_MS: 30 * ONE_SECOND,
  AUTOMATIC_RESEND: false,
  // One history entry per reserved send. Never evict request identities while their
  // operation is authorized; when full, reject another reservation instead.
  MAX_ISSUE_HISTORY_ENTRIES: MAX_DAILY_SENDS,
} as const;
