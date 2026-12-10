import type { Request, Response } from "express";

import { diContainer } from "../../../../di/container.js";
import { DI_TOKENS } from "../../../../di/tokens.js";

import {
  HttpStatusCode,
  SuccessMessage,
} from "../../../../shared/constants/enums/index.js";

import {
  sendSuccessResponse,
} from "../../../../shared/responses/index.js";

// Request DTOs
import type {
  IGetMasterDataListDTO,
  ICreateMasterDataDTO,
  IUpdateMasterDataDTO,
  IUpdateMasterDataStatusDTO,
} from "../../application/dto/master-data-request.dto.js";

// Use cases
import type { GetMasterDataListUseCase } from "../../application/use-cases/get-master-data-list.use-case.js";

import type { CreateMasterDataUseCase } from "../../application/use-cases/create-master-data.use-case.js";

import type { UpdateMasterDataUseCase } from "../../application/use-cases/update-master-data.use-case.js";

import type { UpdateMasterDataStatusUseCase } from "../../application/use-cases/update-master-data-status.use-case.js";

export class AdminMasterDataController {
  // ==============================
  // Get master data options
  // ==============================

  getOptions = async (
    _req: Request,
    res: Response,
  ): Promise<void> => {
    const query =
      res.locals.validatedData.query as IGetMasterDataListDTO;

    const useCase =
      diContainer.resolve<GetMasterDataListUseCase>(
        DI_TOKENS.MASTER_DATA
          .GET_MASTER_DATA_LIST_USE_CASE,
      );

    const data = await useCase.execute(query);

    sendSuccessResponse(
      res,
      HttpStatusCode.OK,
      SuccessMessage.MASTER_DATA_FETCHED,
      data,
    );
  };

  // ==============================
  // Create master data option
  // ==============================

  createOption = async (
    _req: Request,
    res: Response,
  ): Promise<void> => {
    const body =
      res.locals.validatedData.body as ICreateMasterDataDTO;

    const useCase =
      diContainer.resolve<CreateMasterDataUseCase>(
        DI_TOKENS.MASTER_DATA
          .CREATE_MASTER_DATA_USE_CASE,
      );

    const data = await useCase.execute(body);

    sendSuccessResponse(
      res,
      HttpStatusCode.CREATED,
      SuccessMessage.MASTER_DATA_CREATED,
      data,
    );
  };

  // ==============================
  // Update master data option
  // ==============================

  updateOption = async (
    _req: Request,
    res: Response,
  ): Promise<void> => {
    const { id } =
      res.locals.validatedData.params as {
        id: string;
      };

    const body =
      res.locals.validatedData.body as Omit<
        IUpdateMasterDataDTO,
        "id"
      >;

    const useCase =
      diContainer.resolve<UpdateMasterDataUseCase>(
        DI_TOKENS.MASTER_DATA
          .UPDATE_MASTER_DATA_USE_CASE,
      );

    const data = await useCase.execute({
      ...body,
      id,
    });

    sendSuccessResponse(
      res,
      HttpStatusCode.OK,
      SuccessMessage.MASTER_DATA_UPDATED,
      data,
    );
  };

  // ==============================
  // Update master data status
  // ==============================

  updateOptionStatus = async (
    _req: Request,
    res: Response,
  ): Promise<void> => {
    const { id } =
      res.locals.validatedData.params as {
        id: string;
      };

    const body =
      res.locals.validatedData.body as Omit<
        IUpdateMasterDataStatusDTO,
        "id"
      >;

    const useCase =
      diContainer.resolve<UpdateMasterDataStatusUseCase>(
        DI_TOKENS.MASTER_DATA
          .UPDATE_MASTER_DATA_STATUS_USE_CASE,
      );

    const data = await useCase.execute({
      id,
      isActive: body.isActive,
    });

    const message = data.isActive
      ? SuccessMessage.MASTER_DATA_ACTIVATED
      : SuccessMessage.MASTER_DATA_DEACTIVATED;

    sendSuccessResponse(
      res,
      HttpStatusCode.OK,
      message,
      data,
    );
  };
}