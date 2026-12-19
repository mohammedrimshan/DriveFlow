import { createHash } from "node:crypto";

import {
  ErrorMessage, RegistrationDraftSessionScope, RegistrationDraftStatus, RegistrationSource,
} from "../../../../shared/constants/enums/index.js";
import { ConflictError, UnauthorizedError } from "../../../../shared/errors/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { IRegistrationDraftSession } from "../../domain/entities/registration-draft-session.entity.js";
import type { IStudentRegistrationDraft } from "../../domain/entities/student-registration-draft.entity.js";
import type { IRegistrationDraftSessionRepository } from "../../domain/repositories/registration-draft-session.repository.interface.js";
import type { IStudentRegistrationDraftRepository } from "../../domain/repositories/student-registration-draft.repository.interface.js";
import type { IRegistrationCredentialService } from "../../domain/services/registration-credential.service.interface.js";

export interface ISelfRegistrationAccess {
  draft: IStudentRegistrationDraft;
  session: IRegistrationDraftSession;
  email: string;
  phone: string;
}

export function registrationConflict(): ConflictError {
  return new ConflictError(ErrorMessage.REGISTRATION_CONFLICT);
}

export function currentRevision(draft: IStudentRegistrationDraft, revision: number): void {
  if (draft.revision !== revision) throw registrationConflict();
}

export function contactBinding(access: ISelfRegistrationAccess) {
  return {
    email: access.email,
    phone: access.phone,
    emailVerificationRevision: access.draft.emailVerificationRevision,
    phoneVerificationRevision: access.draft.phoneVerificationRevision,
  };
}

export function activationBinding(access: ISelfRegistrationAccess): string {
  return createHash("sha256")
    .update(JSON.stringify(["student-activation:v1", access.draft.id, access.session.id, access.draft.revision,
      access.draft.emailVerificationRevision, access.draft.phoneVerificationRevision]))
    .digest("base64url");
}

export function safeDraft(access: ISelfRegistrationAccess) {
  const { draft, session, email, phone } = access;
  return {
    id: draft.id,
    revision: draft.revision,
    expiresAt: session.expiresAt,
    contactsVerified: session.scope === RegistrationDraftSessionScope.CONTACT_VERIFIED_REGISTRATION,
    ...(session.scope === RegistrationDraftSessionScope.CONTACT_VERIFIED_REGISTRATION ? {
      email, phone,
      personalDetails: draft.personalDetails === null ? null : {
        ...draft.personalDetails, dateOfBirth: draft.personalDetails.dateOfBirth.toISOString().slice(0, 10),
      },
      presentAddress: draft.presentAddress,
      permanentAddress: draft.permanentAddress,
      selectedVehicleClassIds: draft.selectedVehicleClassIds,
      captchaBinding: activationBinding(access),
    } : {}),
  };
}

export class SelfRegistrationAccessService {
  constructor(
    private readonly drafts: Pick<IStudentRegistrationDraftRepository, "findById">,
    private readonly sessions: Pick<IRegistrationDraftSessionRepository, "findActiveByCredentialHash" | "touchActive">,
    private readonly credentials: IRegistrationCredentialService,
  ) {}

  async load(
    credential: string,
    scope?: RegistrationDraftSessionScope,
    context?: ITransactionContext,
  ): Promise<ISelfRegistrationAccess> {
    let hash: string;
    try { hash = this.credentials.hash(credential); }
    catch { throw new UnauthorizedError(); }

    const session = await this.sessions.findActiveByCredentialHash(hash, new Date(), context);
    if (!session || session.revokedAt ||
      (scope !== undefined && session.scope !== scope) ||
      (session.scope !== RegistrationDraftSessionScope.SELF_REGISTRATION &&
        session.scope !== RegistrationDraftSessionScope.CONTACT_VERIFIED_REGISTRATION)) {
      throw new UnauthorizedError();
    }
    const draft = await this.drafts.findById(session.draftId, context);
    const now = new Date();
    if (!draft || draft.registrationSource !== RegistrationSource.SELF ||
      draft.status !== RegistrationDraftStatus.IN_PROGRESS || draft.expiresAt <= now ||
      session.expiresAt <= now || session.expiresAt > draft.expiresAt ||
      !draft.proposedEmail || !draft.proposedPhone) throw new UnauthorizedError();

    if (session.scope === RegistrationDraftSessionScope.CONTACT_VERIFIED_REGISTRATION) {
      const grant = draft.verifiedContacts;
      if (!grant || grant.sessionId !== session.id || grant.expiresAt <= now ||
        grant.expiresAt.getTime() !== session.expiresAt.getTime()) throw new UnauthorizedError();
    }
    return { draft, session, email: draft.proposedEmail, phone: draft.proposedPhone };
  }

  async lock(access: ISelfRegistrationAccess, context: ITransactionContext): Promise<void> {
    if (!await this.sessions.touchActive(access.session, new Date(), context)) throw registrationConflict();
  }
}
