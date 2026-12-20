import express, { type Express } from "express";
import helmet from "helmet";
import cors from "cors";
import compression from "compression";
import cookieParser from "cookie-parser";
import morgan from "morgan";
import type { DependencyContainer } from "tsyringe";

import { env } from "./config/env.config.js";
import { CORS_CONFIG } from "./config/cors.config.js";
import { diContainer } from "./di/container.js";
import { DI_TOKENS } from "./di/tokens.js";
import { logger } from "./infrastructure/logger/logger.js";
import { generalRateLimiter } from "./middleware/rate-limit.middleware.js";
import { csrfMiddleware } from "./middleware/csrf.middleware.js";
import { notFoundMiddleware } from "./middleware/not-found.middleware.js";
import { errorMiddleware } from "./middleware/error.middleware.js";
import healthRoutes from "./modules/health/presentation/routes/health.routes.js";
import authRoutes from "./modules/auth/presentation/routes/auth.routes.js";
import masterDataRoutes, { createMasterDataRouter, normalMasterDataReadAccess } from "./modules/master-data/presentation/routes/master-data.routes.js";
import type { SelfRegistrationAccessService } from "./modules/students/application/services/self-registration-access.js";
import type { ISelfRegistrationUseCases } from "./modules/students/presentation/controllers/self-registration.controller.js";
import { allowRegistrationMasterData } from "./modules/students/presentation/middleware/registration-draft.middleware.js";
import { createSelfRegistrationRouter } from "./modules/students/presentation/routes/self-registration.routes.js";
import { createCoursePackageRouter } from "./modules/courses/presentation/routes/course-package.routes.js";
import type { CoursePackageController } from "./modules/courses/presentation/controllers/course-package.controller.js";
import { createMobileRegistrationRouter, requireVerifiedMobileRegistration } from "./modules/students/presentation/routes/mobile-registration.routes.js";
import type { MobileRegistrationService } from "./modules/students/application/services/mobile-registration.service.js";
import { CookieName } from "./shared/constants/enums/index.js";
import { ForbiddenError } from "./shared/errors/index.js";

export function createApp(container: DependencyContainer = diContainer, coursePackagesEnabled = env.COURSE_PACKAGES_ENABLED,
  mobileRegistrationEnabled = env.STUDENT_MOBILE_REGISTRATION_ENABLED): Express {
  // Explicit app configurations allow isolated tests of both flag states. Runtime follows validated environment configuration.
  const coursesEnabled = env.NODE_ENV === "test" ? coursePackagesEnabled : env.COURSE_PACKAGES_ENABLED;
  const mobileEnabled = env.NODE_ENV === "test" ? mobileRegistrationEnabled : env.STUDENT_MOBILE_REGISTRATION_ENABLED;
  const app = express();
  app.disable("x-powered-by");

  app.use(helmet());
  app.use(cors(CORS_CONFIG));
  if (env.NODE_ENV !== "test") {
    app.use(morgan(":method :status :response-time ms", {
      stream: { write: (message) => logger.info(message.trim()) },
    }));
  }

  if (coursesEnabled) {
    app.use(`${env.API_PREFIX}/courses/admin`, (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  }
  if (mobileEnabled) app.use(`${env.API_PREFIX}/students/mobile-registration`, (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  app.use(env.API_PREFIX, generalRateLimiter);
  app.use(env.API_PREFIX, csrfMiddleware);
  app.use(compression());
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));
  app.use(cookieParser());

  app.use(`${env.API_PREFIX}/health`, healthRoutes);
  if (mobileEnabled) app.post(`${env.API_PREFIX}/auth/register/student`, notFoundMiddleware);
  app.use(`${env.API_PREFIX}/auth`, authRoutes);

  const tokens = DI_TOKENS.STUDENTS;
  if (mobileEnabled && coursesEnabled && container.isRegistered(tokens.MOBILE_REGISTRATION)) {
    const service = container.resolve<MobileRegistrationService>(tokens.MOBILE_REGISTRATION);
    app.use(env.API_PREFIX, createMobileRegistrationRouter(service));
    const mobileRead = requireVerifiedMobileRegistration(service);
    app.use(`${env.API_PREFIX}/master-data`, createMasterDataRouter((req, res, next) => {
      if (req.cookies?.[CookieName.REGISTRATION_DRAFT] !== undefined) {
        if (req.path.toLowerCase().replace(/\/$/, "") === "/vehicle-classes") return next(new ForbiddenError());
        return mobileRead(req, res, next);
      }
      return normalMasterDataReadAccess(req, res, next);
    }));
  } else if (!mobileEnabled && container.isRegistered(tokens.ACCESS)) {
    const access = container.resolve<SelfRegistrationAccessService>(tokens.ACCESS);
    const useCases: ISelfRegistrationUseCases = {
      create: container.resolve(tokens.CREATE),
      get: container.resolve(tokens.GET),
      otp: container.resolve(tokens.CONTACT_OTP),
      save: container.resolve(tokens.SAVE),
      activate: container.resolve(tokens.ACTIVATE),
    };
    app.use(env.API_PREFIX, createSelfRegistrationRouter(useCases, access));
    app.use(`${env.API_PREFIX}/master-data`, createMasterDataRouter(allowRegistrationMasterData(access)));
  } else {
    app.use(`${env.API_PREFIX}/master-data`, masterDataRoutes);
  }

  if (coursesEnabled && container.isRegistered(DI_TOKENS.COURSES.CONTROLLER)) {
    app.use(`${env.API_PREFIX}/courses`, createCoursePackageRouter(container.resolve<CoursePackageController>(DI_TOKENS.COURSES.CONTROLLER)));
  }
  app.use(notFoundMiddleware);
  app.use(errorMiddleware);
  return app;
}

export default createApp();
