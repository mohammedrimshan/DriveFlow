const draftSessionValidityMs = 24 * 60 * 60 * 1000;

export const MOBILE_REGISTRATION_POLICY_VERSION = 2 as const;

export const REGISTRATION_DRAFT_CONFIG = {
  DRAFT_VALIDITY_MS: 7 * draftSessionValidityMs,
  DRAFT_SESSION_VALIDITY_MS: draftSessionValidityMs,
  HANDOFF_VALIDITY_MS: 30 * 60 * 1000,
  ACTIVATED_METADATA_RETENTION_MS: 24 * 60 * 60 * 1000,
} as const;
