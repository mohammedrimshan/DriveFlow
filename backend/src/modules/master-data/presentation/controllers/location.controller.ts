import type { Request, Response } from "express";

import { diContainer } from "../../../../di/container.js";
import { DI_TOKENS } from "../../../../di/tokens.js";

import {
  HttpStatusCode,
  SuccessMessage,
  LocationType,
} from "../../../../shared/constants/enums/index.js";

import {
  sendSuccessResponse,
} from "../../../../shared/responses/index.js";

import type { GetCountriesUseCase } from "../../application/use-cases/get-countries.use-case.js";

import type { GetLocationsByParentUseCase } from "../../application/use-cases/get-locations-by-parent.use-case.js";

export class LocationController {
  // ==============================
  // Get countries
  // ==============================

  getCountries = async (
    _req: Request,
    res: Response,
  ): Promise<void> => {
    const useCase =
      diContainer.resolve<GetCountriesUseCase>(
        DI_TOKENS.MASTER_DATA
          .GET_COUNTRIES_USE_CASE,
      );

    const data = await useCase.execute();

    sendSuccessResponse(
      res,
      HttpStatusCode.OK,
      SuccessMessage.COUNTRIES_FETCHED,
      data,
    );
  };

  // ==============================
  // Get states
  // ==============================

  getStates = async (
    _req: Request,
    res: Response,
  ): Promise<void> => {
    const { countryId } =
      res.locals.validatedData.query as {
        countryId: string;
      };

    await this.getLocations(
      res,
      countryId,
      LocationType.STATE,
      SuccessMessage.STATES_FETCHED,
    );
  };

  // ==============================
  // Get districts
  // ==============================

  getDistricts = async (
    _req: Request,
    res: Response,
  ): Promise<void> => {
    const { stateId } =
      res.locals.validatedData.query as {
        stateId: string;
      };

    await this.getLocations(
      res,
      stateId,
      LocationType.DISTRICT,
      SuccessMessage.DISTRICTS_FETCHED,
    );
  };

  // ==============================
  // Get sub-districts
  // ==============================

  getSubDistricts = async (
    _req: Request,
    res: Response,
  ): Promise<void> => {
    const { districtId } =
      res.locals.validatedData.query as {
        districtId: string;
      };

    await this.getLocations(
      res,
      districtId,
      LocationType.SUB_DISTRICT,
      SuccessMessage.SUB_DISTRICTS_FETCHED,
    );
  };

  // ==============================
  // Get villages
  // ==============================

  getVillages = async (
    _req: Request,
    res: Response,
  ): Promise<void> => {
    const { subDistrictId } =
      res.locals.validatedData.query as {
        subDistrictId: string;
      };

    await this.getLocations(
      res,
      subDistrictId,
      LocationType.VILLAGE,
      SuccessMessage.VILLAGES_FETCHED,
    );
  };

  // ==============================
  // Get towns
  // ==============================

  getTowns = async (
    _req: Request,
    res: Response,
  ): Promise<void> => {
    const { subDistrictId } =
      res.locals.validatedData.query as {
        subDistrictId: string;
      };

    await this.getLocations(
      res,
      subDistrictId,
      LocationType.TOWN,
      SuccessMessage.TOWNS_FETCHED,
    );
  };

  // ==============================
  // Shared location retrieval
  // ==============================

  private async getLocations(
    res: Response,
    parentId: string,
    type: LocationType,
    message: SuccessMessage,
  ): Promise<void> {
    const useCase =
      diContainer.resolve<GetLocationsByParentUseCase>(
        DI_TOKENS.MASTER_DATA
          .GET_LOCATIONS_BY_PARENT_USE_CASE,
      );

    const data = await useCase.execute({
      parentId,
      type,
    });

    sendSuccessResponse(
      res,
      HttpStatusCode.OK,
      message,
      data,
    );
  }
}