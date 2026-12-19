import { z } from "zod";

import { REGISTRATION_DRAFT_CONFIG } from "../../../../config/registration-draft.config.js";
import { ErrorMessage, RegistrationDraftSessionScope, RegistrationDraftStatus, RegistrationSource } from "../../../../shared/constants/enums/index.js";
import { ValidationError } from "../../../../shared/errors/index.js";
import type { ITransactionManager } from "../../../../shared/interfaces/transaction-manager.interface.js";
import { normalizeIndianMobile } from "../../../../shared/validators/indian-mobile.validator.js";
import type { IRegistrationDraftSessionRepository } from "../../domain/repositories/registration-draft-session.repository.interface.js";
import type { IStudentRegistrationDraftRepository } from "../../domain/repositories/student-registration-draft.repository.interface.js";
import type { IRegistrationCredentialService } from "../../domain/services/registration-credential.service.interface.js";
import type { ICreateSelfRegistrationDTO } from "../dto/self-registration.dto.js";
import { safeDraft } from "../services/self-registration-access.js";

const emailAddress = z.string().trim().toLowerCase().pipe(z.email());

export class CreateSelfRegistrationDraftUseCase {
  constructor(
    private readonly drafts: Pick<IStudentRegistrationDraftRepository, "create">,
    private readonly sessions: Pick<IRegistrationDraftSessionRepository, "create">,
    private readonly credentials: IRegistrationCredentialService,
    private readonly transactions: ITransactionManager,
  ) {}

  async execute(input: ICreateSelfRegistrationDTO) {
    const { data: email } = emailAddress.safeParse(input.email);
    const phone = normalizeIndianMobile(input.phone);
    if (!email || !phone) throw new ValidationError(ErrorMessage.INVALID_REQUEST);

    // Public draft creation is deliberately uniform. Check duplicates after both contacts are proven.
    const issued = this.credentials.generate();
    return this.transactions.execute(async (context) => {
      const now = Date.now();
      const expiresAt = new Date(now + REGISTRATION_DRAFT_CONFIG.DRAFT_VALIDITY_MS);
      const draft = await this.drafts.create({
        registrationSource: RegistrationSource.SELF, createdByUserId: null, status: RegistrationDraftStatus.IN_PROGRESS,
        proposedEmail: email, proposedPhone: phone, personalDetails: null, presentAddress: null, permanentAddress: null,
        selectedVehicleClassIds: [], handoffInformation: null, activatedUserId: null, activatedAt: null,
        revision: 1, expiresAt, purgeAt: expiresAt,
      }, context);
      const session = await this.sessions.create({
        draftId: draft.id, scope: RegistrationDraftSessionScope.SELF_REGISTRATION,
        credentialHash: issued.credentialHash, revokedAt: null, lastUsedAt: null,
        expiresAt: new Date(Math.min(expiresAt.getTime(), now + REGISTRATION_DRAFT_CONFIG.DRAFT_SESSION_VALIDITY_MS)),
      }, context);

      // The presentation layer must use the credential for the restricted HttpOnly cookie only.
      return { credential: issued.credential, draft: safeDraft({ draft, session, email, phone }) };
    });
  }
}
