import type { Request, Response } from "express";

import { diContainer } from "../../../../di/container.js";
import { DI_TOKENS } from "../../../../di/tokens.js";

import {
  HttpStatusCode,
  SuccessMessage,
  MasterDataType,
} from "../../../../shared/constants/enums/index.js";

import {
  sendSuccessResponse,
} from "../../../../shared/responses/index.js";

// Static dropdown use cases
import type { GetGenderOptionsUseCase } from "../../application/use-cases/get-gender-options.use-case.js";

import type { GetBloodGroupOptionsUseCase } from "../../application/use-cases/get-blood-group-options.use-case.js";

import type { GetRelationTypeOptionsUseCase } from "../../application/use-cases/get-relation-type-options.use-case.js";

import type { GetResidenceTypeOptionsUseCase } from "../../application/use-cases/get-residence-type-options.use-case.js";

// Dynamic master data use case
import type { GetMasterDataByTypeUseCase } from "../../application/use-cases/get-master-data-by-type.use-case.js";

export class MasterDataController {
  // ==============================
  // Get gender options
  // ==============================

  getGenders = (
    _req: Request,
    res: Response,
  ): void => {
    const useCase =
      diContainer.resolve<GetGenderOptionsUseCase>(
        DI_TOKENS.MASTER_DATA
          .GET_GENDER_OPTIONS_USE_CASE,
      );

    const data = useCase.execute();

    sendSuccessResponse(
      res,
      HttpStatusCode.OK,
      SuccessMessage.MASTER_DATA_FETCHED,
      data,
    );
  };

  // ==============================
  // Get blood group options
  // ==============================

  getBloodGroups = (
    _req: Request,
    res: Response,
  ): void => {
    const useCase =
      diContainer.resolve<GetBloodGroupOptionsUseCase>(
        DI_TOKENS.MASTER_DATA
          .GET_BLOOD_GROUP_OPTIONS_USE_CASE,
      );

    const data = useCase.execute();

    sendSuccessResponse(
      res,
      HttpStatusCode.OK,
      SuccessMessage.MASTER_DATA_FETCHED,
      data,
    );
  };

  // ==============================
  // Get relationship type options
  // ==============================

  getRelationshipTypes = (
    _req: Request,
    res: Response,
  ): void => {
    const useCase =
      diContainer.resolve<GetRelationTypeOptionsUseCase>(
        DI_TOKENS.MASTER_DATA
          .GET_RELATION_TYPE_OPTIONS_USE_CASE,
      );

    const data = useCase.execute();

    sendSuccessResponse(
      res,
      HttpStatusCode.OK,
      SuccessMessage.MASTER_DATA_FETCHED,
      data,
    );
  };

  // ==============================
  // Get residence type options
  // ==============================

  getResidenceTypes = (
    _req: Request,
    res: Response,
  ): void => {
    const useCase =
      diContainer.resolve<GetResidenceTypeOptionsUseCase>(
        DI_TOKENS.MASTER_DATA
          .GET_RESIDENCE_TYPE_OPTIONS_USE_CASE,
      );

    const data = useCase.execute();

    sendSuccessResponse(
      res,
      HttpStatusCode.OK,
      SuccessMessage.MASTER_DATA_FETCHED,
      data,
    );
  };

  // ==============================
  // Get qualifications
  // ==============================

  getQualifications = async (
    _req: Request,
    res: Response,
  ): Promise<void> => {
    const useCase =
      diContainer.resolve<GetMasterDataByTypeUseCase>(
        DI_TOKENS.MASTER_DATA
          .GET_MASTER_DATA_BY_TYPE_USE_CASE,
      );

    const data = await useCase.execute({
      type: MasterDataType.QUALIFICATION,
    });

    sendSuccessResponse(
      res,
      HttpStatusCode.OK,
      SuccessMessage.MASTER_DATA_FETCHED,
      data,
    );
  };

  // ==============================
  // Get vehicle classes
  // ==============================

  getVehicleClasses = async (
    _req: Request,
    res: Response,
  ): Promise<void> => {
    const useCase =
      diContainer.resolve<GetMasterDataByTypeUseCase>(
        DI_TOKENS.MASTER_DATA
          .GET_MASTER_DATA_BY_TYPE_USE_CASE,
      );

    const data = await useCase.execute({
      type: MasterDataType.VEHICLE_CLASS,
    });

    sendSuccessResponse(
      res,
      HttpStatusCode.OK,
      SuccessMessage.MASTER_DATA_FETCHED,
      data,
    );
  };
}