import { REGISTRATION_DRAFT_CONFIG } from "../../../../config/registration-draft.config.js";
import {
  ErrorCode, ErrorMessage, HttpStatusCode, RegistrationDraftSessionScope, RegistrationDraftStatus, RegistrationSource,
} from "../../../../shared/constants/enums/index.js";
import { AppError, ValidationError } from "../../../../shared/errors/index.js";
import type { ITransactionManager } from "../../../../shared/interfaces/transaction-manager.interface.js";
import { passwordValidator } from "../../../../shared/validators/password.validator.js";
import type { IUserRepository } from "../../../auth/domain/repositories/user.repository.interface.js";
import type { IPasswordService } from "../../../auth/domain/services/password.service.interface.js";
import type { IStudentRegistrationDraft } from "../../domain/entities/student-registration-draft.entity.js";
import type { IRegistrationDraftSessionRepository } from "../../domain/repositories/registration-draft-session.repository.interface.js";
import type { IStudentProfileRepository } from "../../domain/repositories/student-profile.repository.interface.js";
import type { IStudentRegistrationDraftRepository } from "../../domain/repositories/student-registration-draft.repository.interface.js";
import type { ICaptchaVerificationService } from "../../domain/services/captcha-verification.service.interface.js";
import type { IActivateSelfRegistrationDTO } from "../dto/self-registration.dto.js";
import {
  activationBinding, contactBinding, currentRevision, registrationConflict, type SelfRegistrationAccessService,
} from "../services/self-registration-access.js";
import type { SelfRegistrationValidation } from "../services/self-registration-validation.js";

const verifiedScope = RegistrationDraftSessionScope.CONTACT_VERIFIED_REGISTRATION;

function completeDetails(draft: IStudentRegistrationDraft) {
  const { personalDetails, presentAddress, permanentAddress, selectedVehicleClassIds } = draft;
  if (!personalDetails || !presentAddress || !permanentAddress || selectedVehicleClassIds.length === 0) {
    throw new ValidationError(ErrorMessage.PROFILE_INCOMPLETE);
  }
  return { personalDetails, presentAddress, permanentAddress, selectedVehicleClassIds };
}

export class ActivateSelfRegistrationUseCase {
  constructor(
    private readonly access: SelfRegistrationAccessService,
    private readonly drafts: Pick<IStudentRegistrationDraftRepository, "activateVerifiedSelfRegistration">,
    private readonly sessions: Pick<IRegistrationDraftSessionRepository, "revokeAllByDraftId">,
    private readonly profiles: Pick<IStudentProfileRepository, "create">,
    private readonly users: Pick<IUserRepository, "registrationContactsAvailable" | "createVerifiedSelfRegisteredStudent">,
    private readonly validation: SelfRegistrationValidation,
    private readonly captcha: ICaptchaVerificationService,
    private readonly passwords: IPasswordService,
    private readonly transactions: ITransactionManager,
  ) {}

  async execute(credential: string, input: IActivateSelfRegistrationDTO, remoteIp?: string) {
    if (!passwordValidator.safeParse(input.password).success || input.password !== input.passwordConfirmation ||
      typeof input.captchaToken !== "string" || !input.captchaToken.trim()) {
      throw new ValidationError(ErrorMessage.INVALID_REQUEST);
    }

    const snapshot = await this.access.load(credential, verifiedScope);
    currentRevision(snapshot.draft, input.revision);
    completeDetails(snapshot.draft);
    const expectedBinding = activationBinding(snapshot);
    const captcha = await this.captcha.verify({
      token: input.captchaToken, action: "student_registration_activation", expectedBinding, remoteIp,
    });
    if (!captcha.verified) {
      if (captcha.reason === "unavailable") {
        throw new AppError(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE, HttpStatusCode.SERVICE_UNAVAILABLE, ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE);
      }
      throw new ValidationError(ErrorMessage.REGISTRATION_CAPTCHA_INVALID);
    }

    const passwordHash = await this.passwords.hash(input.password);
    try {
      return await this.transactions.execute(async (context) => {
        const accessed = await this.access.load(credential, verifiedScope, context);
        currentRevision(accessed.draft, input.revision);
        if (activationBinding(accessed) !== expectedBinding) throw registrationConflict();
        const details = completeDetails(accessed.draft);
        await this.validation.revalidate(details, context);
        await this.access.lock(accessed, context);
        if (!await this.users.registrationContactsAvailable(accessed.email, accessed.phone, context)) {
          throw registrationConflict();
        }
        const user = await this.users.createVerifiedSelfRegisteredStudent({
          email: accessed.email, phone: accessed.phone, passwordHash,
        }, context);
        await this.profiles.create({
          ...details, userId: user.id, registrationSource: RegistrationSource.SELF, registeredBy: null,
          registrationProgress: {
            personalDetailsCompleted: true, addressDetailsCompleted: true, vehicleClassesCompleted: true,
          },
          reviewInformation: null, revision: 1,
        }, context);

        const now = new Date();
        const activated = await this.drafts.activateVerifiedSelfRegistration({
          id: accessed.draft.id, registrationSessionId: accessed.session.id, expectedRevision: input.revision,
          expectedStatus: RegistrationDraftStatus.IN_PROGRESS, now,
        }, contactBinding(accessed), user.id, new Date(now.getTime() + REGISTRATION_DRAFT_CONFIG.ACTIVATED_METADATA_RETENTION_MS), context);
        if (!activated) throw registrationConflict();
        await this.sessions.revokeAllByDraftId(accessed.draft.id, now, context);
        return { activated: true as const, loginRequired: true as const };
      });
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
        throw registrationConflict();
      }
      throw error;
    }
  }
}
