import type { DependencyContainer } from "tsyringe";

import { parseOtpEnvironment } from "../../config/otp-env.config.js";
import { parseEmailOtpEnvironment } from "../../infrastructure/email/email.config.js";
import { createEmailOtpService } from "../../infrastructure/email/email.service.js";
import { FakeSmsService } from "../../infrastructure/sms/fake-sms.service.js";
import { MockSmsService } from "../../infrastructure/sms/mock-sms.service.js";
import { parseSmsEnvironment } from "../../infrastructure/sms/sms.config.js";
import { OtpIssuer } from "../../modules/otp/application/services/otp-issuer.js";
import { OtpProofConsumptionService } from "../../modules/otp/application/services/otp-proof-consumption.service.js";
import { OtpRateLimits } from "../../modules/otp/application/services/otp-rate-limits.js";
import { GenerateOtpUseCase } from "../../modules/otp/application/use-cases/generate-otp.use-case.js";
import { ResendOtpUseCase } from "../../modules/otp/application/use-cases/resend-otp.use-case.js";
import { VerifyOtpUseCase } from "../../modules/otp/application/use-cases/verify-otp.use-case.js";
import { OtpChallengeRepository } from "../../modules/otp/infrastructure/repositories/otp-challenge.repository.js";
import { OtpRateLimitRepository } from "../../modules/otp/infrastructure/repositories/otp-rate-limit.repository.js";
import { NodeOtpSecurityService } from "../../modules/otp/infrastructure/services/node-otp-security.service.js";
import type { ITransactionManager } from "../../shared/interfaces/transaction-manager.interface.js";
import { DI_TOKENS } from "../tokens.js";

export function registerOtpDependencies(container: DependencyContainer, settings: unknown): void {
  const smsConfig = parseSmsEnvironment(settings);
  const emailConfig = parseEmailOtpEnvironment(settings);
  const { hashSecret } = parseOtpEnvironment(settings);
  const sms = smsConfig.SMS_PROVIDER === "mock"
    ? new MockSmsService(smsConfig.NODE_ENV)
    : new FakeSmsService(smsConfig.NODE_ENV);
  const email = createEmailOtpService(emailConfig);
  const challenges = new OtpChallengeRepository();
  const buckets = new OtpRateLimitRepository();
  const security = new NodeOtpSecurityService(hashSecret);
  const limits = new OtpRateLimits(buckets, security);
  const transactions = container.resolve<ITransactionManager>(DI_TOKENS.TRANSACTION_MANAGER);
  const issuer = new OtpIssuer(challenges, limits, security, transactions, sms, email);
  const tokens = DI_TOKENS.OTP;

  container.registerInstance(tokens.CHALLENGE_REPOSITORY, challenges);
  container.registerInstance(tokens.RATE_LIMIT_REPOSITORY, buckets);
  container.registerInstance(tokens.SECURITY, security);
  container.registerInstance(tokens.SMS, sms);
  container.registerInstance(tokens.EMAIL, email);
  container.registerInstance(tokens.RATE_LIMITS, limits);
  container.registerInstance(tokens.ISSUER, issuer);
  container.registerInstance(tokens.PROOFS, new OtpProofConsumptionService(challenges, security));
  container.registerInstance(tokens.GENERATE, new GenerateOtpUseCase(issuer));
  container.registerInstance(tokens.RESEND, new ResendOtpUseCase(issuer));
  container.registerInstance(tokens.VERIFY, new VerifyOtpUseCase(challenges, limits, security, transactions));
}
