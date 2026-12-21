import { Router, type RequestHandler } from "express";

import {
  authMiddleware,
} from "../../../../middleware/auth.middleware.js";
import { UserRole, VerificationStatus } from "../../../../shared/constants/enums/index.js";
import { ForbiddenError } from "../../../../shared/errors/index.js";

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

import { env } from "../../../../config/env.config.js";

export const createNormalMasterDataReadAccess = (admissionsEnabled: boolean): RequestHandler => (req, res, next) => authMiddleware(req, res, (error?: unknown) => {
  if (error) return next(error);
  if (req.auth?.role === UserRole.STUDENT && (req.auth.verificationStatus === VerificationStatus.PENDING || (admissionsEnabled && req.auth.verificationStatus !== VerificationStatus.APPROVED))) return next(new ForbiddenError());
  next();
});

export const normalMasterDataReadAccess: RequestHandler = createNormalMasterDataReadAccess(env.ADMISSION_PAYMENTS_ENABLED);

export function createMasterDataRouter(readAccess: RequestHandler = normalMasterDataReadAccess): Router {
  const router = Router();

  const masterDataController = new MasterDataController();

  const locationController = new LocationController();

  const postalController = new PostalController();

  // ==============================
  // Admin routes
  // ==============================

  router.use("/admin", adminMasterDataRoutes);

  // ==============================
  // Static dropdown routes
  // ==============================

  router.get(
    "/genders",
    readAccess,
    validateRequest({
      query: emptyQuerySchema,
    }),
    masterDataController.getGenders,
  );

  router.get(
    "/blood-groups",
    readAccess,
    validateRequest({
      query: emptyQuerySchema,
    }),
    masterDataController.getBloodGroups,
  );

  router.get(
    "/relationship-types",
    readAccess,
    validateRequest({
      query: emptyQuerySchema,
    }),
    masterDataController.getRelationshipTypes,
  );

  router.get(
    "/residence-types",
    readAccess,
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
    readAccess,
    validateRequest({
      query: emptyQuerySchema,
    }),
    masterDataController.getQualifications,
  );

  router.get(
    "/vehicle-classes",
    readAccess,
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
    readAccess,
    validateRequest({
      query: getCountriesQuerySchema,
    }),
    locationController.getCountries,
  );

  router.get(
    "/states",
    readAccess,
    validateRequest({
      query: getStatesQuerySchema,
    }),
    locationController.getStates,
  );

  router.get(
    "/districts",
    readAccess,
    validateRequest({
      query: getDistrictsQuerySchema,
    }),
    locationController.getDistricts,
  );

  router.get(
    "/sub-districts",
    readAccess,
    validateRequest({
      query: getSubDistrictsQuerySchema,
    }),
    locationController.getSubDistricts,
  );

  router.get(
    "/villages",
    readAccess,
    validateRequest({
      query: getVillagesQuerySchema,
    }),
    locationController.getVillages,
  );

  router.get(
    "/towns",
    readAccess,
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
    readAccess,
    validateRequest({
      params: lookupPincodeParamsSchema,
      query: emptyQuerySchema,
    }),
    postalController.lookupPincode,
  );

  router.use(authMiddleware);
  return router;
}

export default createMasterDataRouter();
