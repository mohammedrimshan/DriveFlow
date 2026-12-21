import type { DependencyContainer } from "tsyringe";
import { ErrorMessage } from "../../shared/constants/enums/index.js";
import type { ITransactionManager } from "../../shared/interfaces/transaction-manager.interface.js";
import { AdmissionRepository } from "../../modules/admissions/infrastructure/repositories/admission.repository.js";
import { AdmissionService } from "../../modules/admissions/application/services/admission.service.js";
import { AdmissionIdentityRepository } from "../../modules/auth/infrastructure/repositories/admission-identity.repository.js";
import { StudentProfileRepository } from "../../modules/students/infrastructure/repositories/student-profile.repository.js";
import { PaymentRepository } from "../../modules/payments/infrastructure/repositories/payment.repository.js";
import { PaymentService } from "../../modules/payments/application/services/payment.service.js";
import { NotificationOutboxRepository } from "../../modules/notifications/infrastructure/notification-outbox.repository.js";
import { FakeReceiptStorage } from "../../modules/payments/infrastructure/services/fake-receipt-storage.js";
import { CloudinaryReceiptStorage } from "../../infrastructure/cloudinary/cloudinary.service.js";
import { parsePrivateCloudinaryConfig } from "../../infrastructure/cloudinary/cloudinary.config.js";
import { DI_TOKENS } from "../tokens.js";

export function registerAdmissionDependencies(container: DependencyContainer, settings: NodeJS.ProcessEnv) {
  // Mandatory admission document policy is unavailable in production.
  const runtime = settings.NODE_ENV;
  if (runtime !== process.env.NODE_ENV || (runtime !== "development" && runtime !== "test")) throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  const storage = runtime === "test" && settings.RECEIPT_STORAGE_PROVIDER === "fake" ? new FakeReceiptStorage() :
    runtime === "development" && settings.RECEIPT_STORAGE_PROVIDER === "cloudinary" ? new CloudinaryReceiptStorage(parsePrivateCloudinaryConfig(settings)) : null;
  if (!storage) throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  const repository = new AdmissionRepository();
  const identities = new AdmissionIdentityRepository();
  const profiles = new StudentProfileRepository();
  const transactions = container.resolve<ITransactionManager>(DI_TOKENS.TRANSACTION_MANAGER);
  const admission = new AdmissionService(repository, identities, profiles, new NotificationOutboxRepository(), transactions, true);
  container.registerInstance(DI_TOKENS.ADMISSIONS.SERVICE, admission);
  container.registerInstance(DI_TOKENS.ADMISSIONS.PAYMENTS, new PaymentService(new PaymentRepository(), repository, admission, identities, profiles, transactions, storage));
}
