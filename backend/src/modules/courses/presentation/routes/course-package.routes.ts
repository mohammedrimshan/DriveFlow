import { Router } from "express";
import { AccountStatus, UserRole } from "../../../../shared/constants/enums/index.js";
import { ForbiddenError } from "../../../../shared/errors/index.js";
import { authMiddleware } from "../../../../middleware/auth.middleware.js";
import { roleMiddleware } from "../../../../middleware/role.middleware.js";
import { verificationMiddleware } from "../../../../middleware/verification.middleware.js";
import { validateRequest } from "../../../../middleware/request-validation.middleware.js";
import type { CoursePackageController } from "../controllers/course-package.controller.js";
import { coursePackageIdSchema, coursePackageListSchema, coursePackageVersionSchema, createCoursePackageSchema,
  emptyCourseQuerySchema, updateCoursePackageSchema } from "../validators/course-package.validator.js";

export function createCoursePackageRouter(controller: CoursePackageController): Router {
  const router = Router();
  router.use("/admin", authMiddleware, roleMiddleware(UserRole.SUPER_ADMIN), verificationMiddleware,
    (req, _res, next) => {
      if (req.auth?.accountStatus !== AccountStatus.ACTIVE) { next(new ForbiddenError()); return; }
      next();
    });
  router.post("/admin/packages", validateRequest({ body: createCoursePackageSchema, query: emptyCourseQuerySchema }), controller.create);
  router.get("/admin/packages", validateRequest({ query: coursePackageListSchema }), controller.list);
  router.get("/admin/packages/:id", validateRequest({ params: coursePackageIdSchema, query: emptyCourseQuerySchema }), controller.get);
  router.patch("/admin/packages/:id", validateRequest({ params: coursePackageIdSchema, body: updateCoursePackageSchema, query: emptyCourseQuerySchema }), controller.update);
  router.post("/admin/packages/:id/activate", validateRequest({ params: coursePackageIdSchema, body: coursePackageVersionSchema, query: emptyCourseQuerySchema }), controller.activate);
  router.post("/admin/packages/:id/deactivate", validateRequest({ params: coursePackageIdSchema, body: coursePackageVersionSchema, query: emptyCourseQuerySchema }), controller.deactivate);
  return router;
}
