import type { IAdmissionRegistration } from "../../modules/students/application/services/admission-registration.interface.js";
import type { DependencyContainer } from "tsyringe";

import { parseTurnstileEnvironment } from "../../config/turnstile.config.js";
import type { IUserRepository, IMobileStudentUserRepository } from "../../modules/auth/domain/repositories/user.repository.interface.js";
import type { IRegistrationCourseRepository } from "../../modules/courses/domain/repositories/course-package.repository.interface.js";
import type { CoursePackageSnapshotService } from "../../modules/courses/application/services/course-package-snapshot.service.js";
import type { IVehicleClassReferenceRepository } from "../../modules/master-data/domain/repositories/vehicle-class-reference.repository.interface.js";
import type { IRevisedOtpChallengeRepository } from "../../modules/otp/domain/repositories/otp-challenge.repository.interface.js";
import type { IOtpSecurityService } from "../../modules/otp/domain/services/otp-security.service.interface.js";
import { MobileRegistrationService } from "../../modules/students/application/services/mobile-registration.service.js";
import type { IPasswordService } from "../../modules/auth/domain/services/password.service.interface.js";
import type { ILocationRepository } from "../../modules/master-data/domain/repositories/location.repository.interface.js";
import type { IMasterDataRepository } from "../../modules/master-data/domain/repositories/master-data.repository.interface.js";
import type { OtpProofConsumptionService } from "../../modules/otp/application/services/otp-proof-consumption.service.js";
import type { GenerateOtpUseCase } from "../../modules/otp/application/use-cases/generate-otp.use-case.js";
import type { ResendOtpUseCase } from "../../modules/otp/application/use-cases/resend-otp.use-case.js";
import type { VerifyOtpUseCase } from "../../modules/otp/application/use-cases/verify-otp.use-case.js";
import { SelfRegistrationAccessService } from "../../modules/students/application/services/self-registration-access.js";
import { SelfRegistrationValidation } from "../../modules/students/application/services/self-registration-validation.js";
import { ActivateSelfRegistrationUseCase } from "../../modules/students/application/use-cases/activate-self-registration.use-case.js";
import { CreateSelfRegistrationDraftUseCase } from "../../modules/students/application/use-cases/create-self-registration-draft.use-case.js";
import { GetSelfRegistrationDraftUseCase } from "../../modules/students/application/use-cases/get-self-registration-draft.use-case.js";
import { SaveSelfRegistrationStepUseCase } from "../../modules/students/application/use-cases/save-self-registration-step.use-case.js";
import { SelfRegistrationOtpUseCase } from "../../modules/students/application/use-cases/self-registration-otp.use-case.js";
import { RegistrationDraftSessionRepository } from "../../modules/students/infrastructure/repositories/registration-draft-session.repository.js";
import { StudentProfileRepository } from "../../modules/students/infrastructure/repositories/student-profile.repository.js";
import { StudentRegistrationDraftRepository } from "../../modules/students/infrastructure/repositories/student-registration-draft.repository.js";
import { RegistrationCredentialService } from "../../modules/students/infrastructure/services/registration-credential.service.js";
import { TurnstileVerificationService } from "../../modules/students/infrastructure/services/turnstile-verification.service.js";
import type { ITransactionManager } from "../../shared/interfaces/transaction-manager.interface.js";
import { DI_TOKENS } from "../tokens.js";
import { registerOtpDependencies } from "./otp.di.js";

function normalizeRegion(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

export function registerStudentRegistrationDependencies(container: DependencyContainer, settings: NodeJS.ProcessEnv, mobile = false, verificationTransport?: typeof fetch): void {
  if (verificationTransport && (settings.NODE_ENV !== "test" || process.env.NODE_ENV !== "test" ||
    settings.MONGODB_URI !== "mongodb://127.0.0.1:27017/driveflow_acceptance?replicaSet=rs0&directConnection=true" ||
    process.env.MONGODB_URI !== settings.MONGODB_URI || process.env.DRIVEFLOW_ACCEPTANCE_AUTHORIZED !== "yes")) {
    throw new Error("Acceptance CAPTCHA transport is not authorized");
  }
  const captcha = new TurnstileVerificationService(parseTurnstileEnvironment(settings), undefined, verificationTransport);
  // Validate configuration and reuse the complete OTP graph when already registered.
  registerOtpDependencies(container, settings);

  const drafts = new StudentRegistrationDraftRepository();
  const sessions = new RegistrationDraftSessionRepository();
  const profiles = new StudentProfileRepository();
  const credentials = new RegistrationCredentialService();
  const transactions = container.resolve<ITransactionManager>(DI_TOKENS.TRANSACTION_MANAGER);
  const access = new SelfRegistrationAccessService(drafts, sessions, credentials);

  const regions = new Set((settings.STUDENT_MANUAL_ADDRESS_REGIONS ?? "").split(",").map(normalizeRegion).filter(Boolean));
  regions.delete("kerala");
  const validation = new SelfRegistrationValidation(
    container.resolve<ILocationRepository>(DI_TOKENS.MASTER_DATA.LOCATION_REPOSITORY),
    container.resolve<IMasterDataRepository>(DI_TOKENS.MASTER_DATA.MASTER_DATA_REPOSITORY),
    { isSupportedOutsideKerala: (name) => regions.has(normalizeRegion(name)) },
  );
  const tokens = DI_TOKENS.STUDENTS;
  const otp = DI_TOKENS.OTP;
  container.registerInstance(tokens.DRAFT_REPOSITORY, drafts);
  container.registerInstance(tokens.SESSION_REPOSITORY, sessions);
  container.registerInstance(tokens.PROFILE_REPOSITORY, profiles);
  container.registerInstance(tokens.CREDENTIALS, credentials);
  container.registerInstance(tokens.CAPTCHA, captcha);
  container.registerInstance(tokens.VALIDATION, validation);
  if (mobile) {
    container.registerInstance(tokens.MOBILE_REGISTRATION, new MobileRegistrationService({ drafts, sessions, profiles, credentials, transactions, captcha, validation,
      ...(container.isRegistered(DI_TOKENS.ADMISSIONS.SERVICE) ? { admission: container.resolve<IAdmissionRegistration>(DI_TOKENS.ADMISSIONS.SERVICE) } : {}),
      users: container.resolve<IMobileStudentUserRepository>(DI_TOKENS.AUTH.USER_REPOSITORY), passwords: container.resolve<IPasswordService>(DI_TOKENS.AUTH.PASSWORD_SERVICE),
      courses: container.resolve<IRegistrationCourseRepository>(DI_TOKENS.COURSES.REPOSITORY), snapshots: container.resolve<CoursePackageSnapshotService>(DI_TOKENS.COURSES.SNAPSHOT),
      references: container.resolve<IVehicleClassReferenceRepository>(DI_TOKENS.MASTER_DATA.VEHICLE_CLASS_REFERENCE_REPOSITORY),
      generate: container.resolve<GenerateOtpUseCase>(otp.GENERATE), resend: container.resolve<ResendOtpUseCase>(otp.RESEND), verify: container.resolve<VerifyOtpUseCase>(otp.VERIFY),
      proofs: container.resolve<OtpProofConsumptionService>(otp.PROOFS), challenges: container.resolve<IRevisedOtpChallengeRepository>(otp.CHALLENGE_REPOSITORY),
      otpSecurity: container.resolve<IOtpSecurityService>(otp.SECURITY),
    }));
    return;
  }
  container.registerInstance(tokens.ACCESS, access);
  container.registerInstance(tokens.CREATE, new CreateSelfRegistrationDraftUseCase(drafts, sessions, credentials, transactions));
  container.registerInstance(tokens.GET, new GetSelfRegistrationDraftUseCase(access));
  container.registerInstance(tokens.CONTACT_OTP, new SelfRegistrationOtpUseCase(
    access, drafts, sessions, credentials, transactions,
    container.resolve<GenerateOtpUseCase>(otp.GENERATE),
    container.resolve<ResendOtpUseCase>(otp.RESEND),
    container.resolve<VerifyOtpUseCase>(otp.VERIFY),
    container.resolve<OtpProofConsumptionService>(otp.PROOFS),
  ));
  container.registerInstance(tokens.SAVE, new SaveSelfRegistrationStepUseCase(access, drafts, validation, transactions));
  container.registerInstance(tokens.ACTIVATE, new ActivateSelfRegistrationUseCase(
    access, drafts, sessions, profiles,
    container.resolve<IUserRepository>(DI_TOKENS.AUTH.USER_REPOSITORY),
    validation, captcha, container.resolve<IPasswordService>(DI_TOKENS.AUTH.PASSWORD_SERVICE), transactions,
  ));
}
