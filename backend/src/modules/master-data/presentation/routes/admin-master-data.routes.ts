import { Router } from "express";

import {
  UserRole,
} from "../../../../shared/constants/enums/index.js";

import {
  authMiddleware,
} from "../../../../middleware/auth.middleware.js";

import {
  roleMiddleware,
} from "../../../../middleware/role.middleware.js";

import {
  verificationMiddleware,
} from "../../../../middleware/verification.middleware.js";

import {
  validateRequest,
} from "../../../../middleware/request-validation.middleware.js";

import {
  AdminMasterDataController,
} from "../controllers/admin-master-data.controller.js";

import {
  getMasterDataListQuerySchema,
  createMasterDataBodySchema,
  updateMasterDataBodySchema,
  updateMasterDataStatusBodySchema,
  masterDataIdParamsSchema,
} from "../validators/master-data.validator.js";

const router: Router = Router();

const adminMasterDataController =
  new AdminMasterDataController();

// ==============================
// Authentication and authorization
// ==============================

router.use(
  authMiddleware,
  roleMiddleware(UserRole.SUPER_ADMIN),
  verificationMiddleware,
);

// ==============================
// Get master data options
// ==============================

router.get(
  "/options",
  validateRequest({
    query: getMasterDataListQuerySchema,
  }),
  adminMasterDataController.getOptions,
);

// ==============================
// Create master data option
// ==============================

router.post(
  "/options",
  validateRequest({
    body: createMasterDataBodySchema,
  }),
  adminMasterDataController.createOption,
);

// ==============================
// Update master data option
// ==============================

router.patch(
  "/options/:id",
  validateRequest({
    params: masterDataIdParamsSchema,
    body: updateMasterDataBodySchema,
  }),
  adminMasterDataController.updateOption,
);

// ==============================
// Activate or deactivate option
// ==============================

router.patch(
  "/options/:id/status",
  validateRequest({
    params: masterDataIdParamsSchema,
    body: updateMasterDataStatusBodySchema,
  }),
  adminMasterDataController.updateOptionStatus,
);

export default router;