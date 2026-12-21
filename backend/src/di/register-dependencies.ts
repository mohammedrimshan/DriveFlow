import "reflect-metadata";

import type {
  DependencyContainer,
} from "tsyringe";
import { instanceCachingFactory } from "tsyringe";
import { isDeepStrictEqual } from "node:util";

import { env } from "../config/env.config.js";
import { MongoTransactionManager } from "../infrastructure/database/mongodb/mongo-transaction-manager.js";
import type { ITransactionManager } from "../shared/interfaces/transaction-manager.interface.js";
import { diContainer } from "./container.js";
import { DI_TOKENS } from "./tokens.js";

import {
  registerAuthDependencies,
} from "./modules/auth.di.js";

import {
  logger,
} from "../infrastructure/logger/logger.js";

import { registerMasterDataDependencies } from "./modules/master-data.di.js";
import { registerAdmissionDependencies } from "./modules/admissions.di.js";
import { registerCourseDependencies } from "./modules/courses.di.js";
import { registerStudentRegistrationDependencies } from "./modules/students.di.js";
import { registerOtpDependencies } from "./modules/otp.di.js";
import { parseSmsEnvironment, type SmsConfig } from "../infrastructure/sms/sms.config.js";
import { ErrorMessage } from "../shared/constants/enums/index.js";

const initializedContainers =
  new WeakMap<DependencyContainer, SmsConfig>();

export function assertAdmissionFeatureConfiguration(configuration: Pick<typeof env, "ADMISSION_PAYMENTS_ENABLED" | "COURSE_PACKAGES_ENABLED" | "STUDENT_SELF_REGISTRATION_ENABLED" | "NODE_ENV">) {
  if (configuration.ADMISSION_PAYMENTS_ENABLED && (!configuration.COURSE_PACKAGES_ENABLED || configuration.STUDENT_SELF_REGISTRATION_ENABLED || configuration.NODE_ENV === "production")) throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
}

export const registerDependencies = (
  container: DependencyContainer = diContainer,
  settings: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: env.NODE_ENV },
  verificationTransport?: typeof fetch,
): void => {
  assertAdmissionFeatureConfiguration(env);
  const smsConfig = parseSmsEnvironment(settings);
  const hasOtp = Object.values(DI_TOKENS.OTP).some((token) => container.isRegistered(token, false));
  if (smsConfig.SMS_PROVIDER === "disabled" && Object.values(DI_TOKENS.OTP).some((token) => container.isRegistered(token, true))) {
    // A child cannot safely claim SMS is disabled while resolving its parent's active graph.
    throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  }
  const previous = initializedContainers.get(container);
  if (previous) {
    if (!isDeepStrictEqual(previous, smsConfig)) throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    if (smsConfig.SMS_PROVIDER !== "disabled") registerOtpDependencies(container, settings);
    return;
  }
  if (env.STUDENT_MOBILE_REGISTRATION_ENABLED && (env.STUDENT_SELF_REGISTRATION_ENABLED || !env.COURSE_PACKAGES_ENABLED || env.NODE_ENV === "production")) {
    throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  }
  if ((env.STUDENT_SELF_REGISTRATION_ENABLED || env.STUDENT_MOBILE_REGISTRATION_ENABLED) && smsConfig.SMS_PROVIDER === "disabled") {
    throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  }

  // If an explicit OTP module was already initialized, check equivalence before
  // registering anything else. Preserve the transaction manager used by that graph.
  if (hasOtp) {
    if (smsConfig.SMS_PROVIDER === "disabled" || !container.isRegistered(DI_TOKENS.TRANSACTION_MANAGER, false)) {
      throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    }
    registerOtpDependencies(container, settings);
  }
  if (!container.isRegistered(DI_TOKENS.TRANSACTION_MANAGER, false)) {
    container.register<ITransactionManager>(DI_TOKENS.TRANSACTION_MANAGER, {
      useFactory: instanceCachingFactory(() => new MongoTransactionManager()),
    });
  }
  if (!hasOtp && smsConfig.SMS_PROVIDER !== "disabled") {
    registerOtpDependencies(container, settings);
  }
  registerAuthDependencies(container);
  registerMasterDataDependencies(container);
  if (env.COURSE_PACKAGES_ENABLED) registerCourseDependencies(container, env.ADMISSION_PAYMENTS_ENABLED);
  if (env.ADMISSION_PAYMENTS_ENABLED) registerAdmissionDependencies(container, settings);
  if (env.STUDENT_SELF_REGISTRATION_ENABLED || env.STUDENT_MOBILE_REGISTRATION_ENABLED) {
    registerStudentRegistrationDependencies(container, settings, env.STUDENT_MOBILE_REGISTRATION_ENABLED, verificationTransport);
  }

  initializedContainers.set(container, smsConfig);

  logger.info(
    "Application dependencies registered successfully"
  );
};
