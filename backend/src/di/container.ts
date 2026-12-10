import "reflect-metadata";

import {
  container,
  type DependencyContainer,
} from "tsyringe";

export const diContainer: DependencyContainer =
  container.createChildContainer();