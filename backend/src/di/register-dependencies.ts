import "reflect-metadata";

import type {
  DependencyContainer,
} from "tsyringe";

import { diContainer } from "./container.js";

import {
  registerAuthDependencies,
} from "./modules/auth.di.js";

import {
  logger,
} from "../infrastructure/logger/logger.js";

import { registerMasterDataDependencies } from "./modules/master-data.di.js";

const initializedContainers =
  new WeakSet<DependencyContainer>();

export const registerDependencies = (
  container: DependencyContainer = diContainer
): void => {

  if (initializedContainers.has(container)) {
    return;
  }

  registerAuthDependencies(container);
  registerMasterDataDependencies(container);

  initializedContainers.add(container);

  logger.info(
    "Application dependencies registered successfully"
  );
};