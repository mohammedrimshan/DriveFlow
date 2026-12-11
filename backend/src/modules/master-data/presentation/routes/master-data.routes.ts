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
  PostalController,
} from "../controllers/postal.controller.js";

import {
  emptyQuerySchema,
} from "../validators/master-data.validator.js";

import {
  lookupPincodeParamsSchema,
} from "../validators/postal.validator.js";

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

const postalController = new PostalController();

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

router.get(
  "/pincode/:pincode",
  validateRequest({
    params: lookupPincodeParamsSchema,
    query: emptyQuerySchema,
  }),
  postalController.lookupPincode,
);

export default router;
