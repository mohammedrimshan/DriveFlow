import type { DependencyContainer } from "tsyringe";
import { isDeepStrictEqual } from "node:util";

import { parseOtpEnvironment } from "../../config/otp-env.config.js";
import { parseEmailOtpEnvironment } from "../../infrastructure/email/email.config.js";
import { createEmailOtpService } from "../../infrastructure/email/email.service.js";
import { createSmsService } from "../../infrastructure/sms/sms.service.js";
import { assertEnabledSmsRuntime, parseSmsEnvironment } from "../../infrastructure/sms/sms.config.js";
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
import { ErrorMessage } from "../../shared/constants/enums/index.js";
import { DI_TOKENS } from "../tokens.js";

interface OtpRegistration {
  configuration: {
    sms: ReturnType<typeof parseSmsEnvironment>;
    email: ReturnType<typeof parseEmailOtpEnvironment>;
    otp: ReturnType<typeof parseOtpEnvironment>;
  };
  transactions: ITransactionManager;
  instances: ReadonlyMap<symbol, unknown>;
}

const registrations = new WeakMap<DependencyContainer, OtpRegistration>();

export function registerOtpDependencies(container: DependencyContainer, settings: unknown): void {
  const smsConfig = parseSmsEnvironment(settings);
  assertEnabledSmsRuntime(smsConfig);
  const emailConfig = parseEmailOtpEnvironment(settings);
  const otpConfig = parseOtpEnvironment(settings);
  const configuration = { sms: smsConfig, email: emailConfig, otp: { hashSecret: otpConfig.hashSecret.toLowerCase() } };
  const transactions = container.resolve<ITransactionManager>(DI_TOKENS.TRANSACTION_MANAGER);
  const tokens = DI_TOKENS.OTP;
  const previous = registrations.get(container);
  if (previous) {
    if (!isDeepStrictEqual(previous.configuration, configuration) || previous.transactions !== transactions ||
      [...previous.instances].some(([token, instance]) => !container.isRegistered(token, false) || container.resolve(token) !== instance)) {
      throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    }
    return;
  }
  // Reject partial or externally registered graphs instead of adding competing tokens.
  if (Object.values(tokens).some((token) => container.isRegistered(token, false))) {
    throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  }

  const sms = createSmsService(smsConfig);
  const email = createEmailOtpService(emailConfig);
  const challenges = new OtpChallengeRepository();
  const buckets = new OtpRateLimitRepository();
  const security = new NodeOtpSecurityService(otpConfig.hashSecret);
  const limits = new OtpRateLimits(buckets, security);
  const issuer = new OtpIssuer(challenges, limits, security, transactions, sms, email, challenges);
  const instances = new Map<symbol, unknown>([
    [tokens.CHALLENGE_REPOSITORY, challenges],
    [tokens.RATE_LIMIT_REPOSITORY, buckets],
    [tokens.SECURITY, security],
    [tokens.SMS, sms],
    [tokens.EMAIL, email],
    [tokens.RATE_LIMITS, limits],
    [tokens.ISSUER, issuer],
    [tokens.PROOFS, new OtpProofConsumptionService(challenges, security, challenges)],
    [tokens.GENERATE, new GenerateOtpUseCase(issuer)],
    [tokens.RESEND, new ResendOtpUseCase(issuer)],
    [tokens.VERIFY, new VerifyOtpUseCase(challenges, limits, security, transactions, challenges)],
  ]);
  for (const [token, instance] of instances) container.registerInstance(token, instance);
  registrations.set(container, { configuration, transactions, instances });
}
