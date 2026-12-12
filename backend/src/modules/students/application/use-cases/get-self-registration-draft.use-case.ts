import { safeDraft, type SelfRegistrationAccessService } from "../services/self-registration-access.js";

export class GetSelfRegistrationDraftUseCase {
  constructor(private readonly access: SelfRegistrationAccessService) {}

  async execute(credential: string) {
    return safeDraft(await this.access.load(credential));
  }
}
