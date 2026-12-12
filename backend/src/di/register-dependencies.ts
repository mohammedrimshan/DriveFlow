import "reflect-metadata";

import type {
  DependencyContainer,
} from "tsyringe";
import { instanceCachingFactory } from "tsyringe";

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
import { registerStudentRegistrationDependencies } from "./modules/students.di.js";

const initializedContainers =
  new WeakSet<DependencyContainer>();

export const registerDependencies = (
  container: DependencyContainer = diContainer
): void => {

  if (initializedContainers.has(container)) {
    return;
  }

  container.register<ITransactionManager>(DI_TOKENS.TRANSACTION_MANAGER, {
    useFactory: instanceCachingFactory(() => new MongoTransactionManager()),
  });
  registerAuthDependencies(container);
  registerMasterDataDependencies(container);
  if (env.STUDENT_SELF_REGISTRATION_ENABLED) {
    registerStudentRegistrationDependencies(container, { ...process.env, NODE_ENV: env.NODE_ENV });
  }

  initializedContainers.add(container);

  logger.info(
    "Application dependencies registered successfully"
  );
};
