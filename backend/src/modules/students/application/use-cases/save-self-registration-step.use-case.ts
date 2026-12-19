import { RegistrationDraftSessionScope, RegistrationDraftStatus } from "../../../../shared/constants/enums/index.js";
import type { ITransactionManager } from "../../../../shared/interfaces/transaction-manager.interface.js";
import type { IStudentRegistrationDraftRepository } from "../../domain/repositories/student-registration-draft.repository.interface.js";
import type { SaveSelfRegistrationStepDTO } from "../dto/self-registration.dto.js";
import { currentRevision, registrationConflict, safeDraft, type SelfRegistrationAccessService } from "../services/self-registration-access.js";
import type { SelfRegistrationValidation } from "../services/self-registration-validation.js";

export class SaveSelfRegistrationStepUseCase {
  constructor(
    private readonly access: SelfRegistrationAccessService,
    private readonly drafts: Pick<IStudentRegistrationDraftRepository, "updateRegistrationStep">,
    private readonly validation: SelfRegistrationValidation,
    private readonly transactions: ITransactionManager,
  ) {}

  async execute(credential: string, input: SaveSelfRegistrationStepDTO) {
    return this.transactions.execute(async (context) => {
      const accessed = await this.access.load(credential, RegistrationDraftSessionScope.CONTACT_VERIFIED_REGISTRATION, context);
      currentRevision(accessed.draft, input.revision);
      const step = await this.validation.prepare(input, accessed.draft, context);
      await this.access.lock(accessed, context);
      const draft = await this.drafts.updateRegistrationStep({
        id: accessed.draft.id, expectedRevision: input.revision, registrationSessionId: accessed.session.id,
        expectedStatus: RegistrationDraftStatus.IN_PROGRESS, now: new Date(),
      }, step, context);
      if (!draft) throw registrationConflict();
      return safeDraft({ ...accessed, draft });
    });
  }
}
