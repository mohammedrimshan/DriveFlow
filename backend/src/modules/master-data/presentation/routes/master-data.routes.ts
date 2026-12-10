import { Router } from "express";

import {
  authMiddleware,
} from "../../../../middleware/auth.middleware.js";

import {
  validateRequest,
} from "../../../../middleware/request-validation.middleware.js";

import {
  MasterDataController,
} from "../controllers/master-data.controller.js";

import {
  LocationController,
} from "../controllers/location.controller.js";

import {
  emptyQuerySchema,
} from "../validators/master-data.validator.js";

import {
  getCountriesQuerySchema,
  getStatesQuerySchema,
  getDistrictsQuerySchema,
  getSubDistrictsQuerySchema,
  getVillagesQuerySchema,
  getTownsQuerySchema,
} from "../validators/location.validator.js";

import adminMasterDataRoutes from "./admin-master-data.routes.js";

const router: Router = Router();

const masterDataController = new MasterDataController();

const locationController = new LocationController();

// ==============================
// Admin routes
// ==============================

router.use("/admin", adminMasterDataRoutes);

// ==============================
// Authentication for dropdowns
// ==============================

router.use(authMiddleware);

// ==============================
// Static dropdown routes
// ==============================

router.get(
  "/genders",
  validateRequest({
    query: emptyQuerySchema,
  }),
  masterDataController.getGenders,
);

router.get(
  "/blood-groups",
  validateRequest({
    query: emptyQuerySchema,
  }),
  masterDataController.getBloodGroups,
);

router.get(
  "/relationship-types",
  validateRequest({
    query: emptyQuerySchema,
  }),
  masterDataController.getRelationshipTypes,
);

router.get(
  "/residence-types",
  validateRequest({
    query: emptyQuerySchema,
  }),
  masterDataController.getResidenceTypes,
);

// ==============================
// Dynamic dropdown routes
// ==============================

router.get(
  "/qualifications",
  validateRequest({
    query: emptyQuerySchema,
  }),
  masterDataController.getQualifications,
);

router.get(
  "/vehicle-classes",
  validateRequest({
    query: emptyQuerySchema,
  }),
  masterDataController.getVehicleClasses,
);

// ==============================
// Geographical routes
// ==============================

router.get(
  "/countries",
  validateRequest({
    query: getCountriesQuerySchema,
  }),
  locationController.getCountries,
);

router.get(
  "/states",
  validateRequest({
    query: getStatesQuerySchema,
  }),
  locationController.getStates,
);

router.get(
  "/districts",
  validateRequest({
    query: getDistrictsQuerySchema,
  }),
  locationController.getDistricts,
);

router.get(
  "/sub-districts",
  validateRequest({
    query: getSubDistrictsQuerySchema,
  }),
  locationController.getSubDistricts,
);

router.get(
  "/villages",
  validateRequest({
    query: getVillagesQuerySchema,
  }),
  locationController.getVillages,
);

router.get(
  "/towns",
  validateRequest({
    query: getTownsQuerySchema,
  }),
  locationController.getTowns,
);

// ==============================
// Postal routes
// ==============================

// PIN code lookup will be registered
// after the postal service implementation
// and dependency injection are completed.

export default router;