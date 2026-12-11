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

import type { ILookupPincodeDTO } from "../../application/dto/postal-request.dto.js";

import type { LookupPincodeUseCase } from "../../application/use-cases/lookup-pincode.use-case.js";

export class PostalController {
  // ==============================
  // Lookup PIN code
  // ==============================

  lookupPincode = async (
    _req: Request,
    res: Response,
  ): Promise<void> => {
    const data =
      res.locals.validatedData.params as ILookupPincodeDTO;

    const useCase =
      diContainer.resolve<LookupPincodeUseCase>(
        DI_TOKENS.MASTER_DATA
          .LOOKUP_PINCODE_USE_CASE,
      );

    const result = await useCase.execute({
      pincode: data.pincode,
    });

    sendSuccessResponse(
      res,
      HttpStatusCode.OK,
      SuccessMessage.PINCODE_FETCHED,
      result,
    );
  };
}