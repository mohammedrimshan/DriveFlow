import { Schema, model, type Model, type Types } from "mongoose";

import { RegistrationDraftSessionScope } from "../../../../shared/constants/enums/index.js";
import type { IRegistrationDraftSession } from "../../domain/entities/registration-draft-session.entity.js";

export interface IRegistrationDraftSessionModel
  extends Omit<IRegistrationDraftSession, "id" | "draftId"> {
  draftId: Types.ObjectId;
}

const registrationDraftSessionSchema = new Schema<IRegistrationDraftSessionModel>({
  draftId: { type: Schema.Types.ObjectId, ref: "StudentRegistrationDraft", required: true },
  credentialHash: { type: String, required: true, select: false },
  scope: { type: String, enum: Object.values(RegistrationDraftSessionScope), required: true },
  expiresAt: { type: Date, required: true },
  revokedAt: { type: Date, default: null },
  lastUsedAt: { type: Date, default: null },
}, { collection: "registration_draft_sessions", timestamps: true, versionKey: false, strict: "throw", autoCreate: false, autoIndex: false });

registrationDraftSessionSchema.index({ credentialHash: 1 }, { name: "uq_draft_session_credential", unique: true });
registrationDraftSessionSchema.index({ draftId: 1, revokedAt: 1 }, { name: "idx_draft_sessions_revocation" });
registrationDraftSessionSchema.index({ expiresAt: 1 }, { name: "ttl_draft_sessions", expireAfterSeconds: 0 });

export const RegistrationDraftSessionModel: Model<IRegistrationDraftSessionModel> =
  model<IRegistrationDraftSessionModel>("RegistrationDraftSession", registrationDraftSessionSchema);
