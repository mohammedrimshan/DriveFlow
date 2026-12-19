import type { RegistrationDraftSessionScope } from "../../../../shared/constants/enums/index.js";

export interface IRegistrationDraftSession {
  id: string;
  draftId: string;
  credentialHash: string;
  scope: RegistrationDraftSessionScope;
  expiresAt: Date;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
