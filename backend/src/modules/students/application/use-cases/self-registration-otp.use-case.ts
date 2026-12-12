import { OtpChannel, OtpPurpose, OtpSubjectType, RegistrationDraftSessionScope, RegistrationDraftStatus } from "../../../../shared/constants/enums/index.js";
import { AppError } from "../../../../shared/errors/index.js";
import type { ITransactionManager } from "../../../../shared/interfaces/transaction-manager.interface.js";
import type { ResolveOtpAuthorization } from "../../../otp/application/services/otp-authorization.js";
import type { OtpProofConsumptionService } from "../../../otp/application/services/otp-proof-consumption.service.js";
import type { GenerateOtpUseCase } from "../../../otp/application/use-cases/generate-otp.use-case.js";
import type { ResendOtpUseCase } from "../../../otp/application/use-cases/resend-otp.use-case.js";
import type { VerifyOtpUseCase } from "../../../otp/application/use-cases/verify-otp.use-case.js";
import type { IRegistrationDraftSessionRepository } from "../../domain/repositories/registration-draft-session.repository.interface.js";
import type { IStudentRegistrationDraftRepository } from "../../domain/repositories/student-registration-draft.repository.interface.js";
import type { IRegistrationCredentialService } from "../../domain/services/registration-credential.service.interface.js";
import type { IVerifyRegistrationContactsDTO } from "../dto/self-registration.dto.js";
import {
  contactBinding, currentRevision, registrationConflict, safeDraft, type SelfRegistrationAccessService,
} from "../services/self-registration-access.js";

const contactScope = RegistrationDraftSessionScope.SELF_REGISTRATION;

export class SelfRegistrationOtpUseCase {
  constructor(
    private readonly access: SelfRegistrationAccessService,
    private readonly drafts: Pick<IStudentRegistrationDraftRepository, "authorizeVerifiedContacts">,
    private readonly sessions: Pick<IRegistrationDraftSessionRepository, "rotateAfterContactVerification">,
    private readonly credentials: IRegistrationCredentialService,
    private readonly transactions: ITransactionManager,
    private readonly generate: Pick<GenerateOtpUseCase, "executeRegistrationPair">,
    private readonly resend: Pick<ResendOtpUseCase, "execute">,
    private readonly verify: Pick<VerifyOtpUseCase, "execute">,
    private readonly proofs: Pick<OtpProofConsumptionService, "isAvailable" | "consume">,
  ) {}

  async sendContacts(credential: string, revision: number, clientIp: string) {
    currentRevision((await this.access.load(credential, contactScope)).draft, revision);
    return this.generate.executeRegistrationPair(
      this.authorize(credential, revision, OtpChannel.EMAIL, clientIp),
      this.authorize(credential, revision, OtpChannel.SMS, clientIp),
    );
  }

  resendContact(credential: string, revision: number, challengeId: string, clientIp: string) {
    return this.resend.execute(challengeId, async (context, channel) => {
      return channel ? this.authorize(credential, revision, channel, clientIp)(context) : null;
    });
  }

  async verifyContacts(credential: string, input: IVerifyRegistrationContactsDTO, clientIp: string) {
    currentRevision((await this.access.load(credential, contactScope)).draft, input.revision);
    const email = this.authorize(credential, input.revision, OtpChannel.EMAIL, clientIp);
    const sms = this.authorize(credential, input.revision, OtpChannel.SMS, clientIp);
    const emailVerified = await this.verifyChannel(input.email, email);
    const smsVerified = await this.verifyChannel(input.sms, sms);
    if (!emailVerified || !smsVerified) return { complete: false as const, emailVerified, smsVerified };

    const replacement = this.credentials.generate();
    return this.transactions.execute(async (context) => {
      const accessed = await this.access.load(credential, contactScope, context);
      currentRevision(accessed.draft, input.revision);
      await this.proofs.consume(input.email.challengeId, email, context);
      await this.proofs.consume(input.sms.challengeId, sms, context);
      const now = new Date();
      const expiresAt = accessed.session.expiresAt;
      const session = await this.sessions.rotateAfterContactVerification({
        id: accessed.session.id, draftId: accessed.draft.id,
        currentCredentialHash: accessed.session.credentialHash, now,
      }, { credentialHash: replacement.credentialHash, expiresAt }, context);
      if (!session) throw registrationConflict();
      const draft = await this.drafts.authorizeVerifiedContacts({
        id: accessed.draft.id, expectedRevision: input.revision, expectedStatus: RegistrationDraftStatus.IN_PROGRESS, now,
      }, contactBinding(accessed), session.id, expiresAt, context);
      if (!draft) throw registrationConflict();

      return { complete: true as const, credential: replacement.credential,
        draft: safeDraft({ ...accessed, draft, session }) };
    });
  }

  private async verifyChannel(input: IVerifyRegistrationContactsDTO["email"], authorization: ResolveOtpAuthorization) {
    try {
      if (await this.transactions.execute((context) => this.proofs.isAvailable(input.challengeId, authorization, context))) {
        return true;
      }
      if (input.otp === undefined) return false;
      await this.verify.execute({ challengeId: input.challengeId, otp: input.otp }, authorization);
      return true;
    } catch (error) {
      if (error instanceof AppError && error.statusCode < 500) return false;
      throw error;
    }
  }

  private authorize(credential: string, revision: number, channel: OtpChannel, clientIp: string): ResolveOtpAuthorization {
    return async (context) => {
      const accessed = await this.access.load(credential, contactScope, context);
      currentRevision(accessed.draft, revision);
      await this.access.lock(accessed, context);
      return {
        channel, clientIp, purpose: OtpPurpose.STUDENT_ACCOUNT_ACTIVATION,
        subjectType: OtpSubjectType.REGISTRATION_DRAFT, subjectId: accessed.draft.id,
        destination: channel === OtpChannel.EMAIL ? accessed.email : accessed.phone,
        operation: [accessed.session.id, String(channel === OtpChannel.EMAIL
          ? accessed.draft.emailVerificationRevision : accessed.draft.phoneVerificationRevision)],
      };
    };
  }
}
