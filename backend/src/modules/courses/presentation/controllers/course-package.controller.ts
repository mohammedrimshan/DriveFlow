import type { Request, Response } from "express";
import { HttpStatusCode, SuccessMessage } from "../../../../shared/constants/enums/index.js";
import { UnauthorizedError } from "../../../../shared/errors/index.js";
import { sendSuccessResponse } from "../../../../shared/responses/index.js";
import type { CoursePackageListDTO, CoursePackageVersionDTO, CreateCoursePackageDTO, UpdateCoursePackageDTO } from "../../application/dto/course-package-request.dto.js";
import type { ActivateCoursePackageUseCase, CreateCoursePackageUseCase, DeactivateCoursePackageUseCase, GetCoursePackageUseCase,
  ListCoursePackagesUseCase, UpdateCoursePackageUseCase } from "../../application/use-cases/course-package.use-cases.js";

function actor(req: Request): string {
  if (!req.auth) throw new UnauthorizedError();
  return req.auth.userId;
}

function packageId(res: Response): string {
  return (res.locals.validatedData.params as { id: string }).id;
}

export class CoursePackageController {
  constructor(private readonly createUseCase: CreateCoursePackageUseCase, private readonly listUseCase: ListCoursePackagesUseCase,
    private readonly getUseCase: GetCoursePackageUseCase, private readonly updateUseCase: UpdateCoursePackageUseCase,
    private readonly activateUseCase: ActivateCoursePackageUseCase, private readonly deactivateUseCase: DeactivateCoursePackageUseCase) {}

  create = async (req: Request, res: Response): Promise<void> => {
    const data = await this.createUseCase.execute(res.locals.validatedData.body as CreateCoursePackageDTO, actor(req));
    sendSuccessResponse(res, HttpStatusCode.CREATED, SuccessMessage.COURSE_CREATED, data);
  };

  list = async (_req: Request, res: Response): Promise<void> => {
    const data = await this.listUseCase.execute(res.locals.validatedData.query as CoursePackageListDTO);
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.COURSE_PACKAGES_FETCHED, data);
  };

  get = async (_req: Request, res: Response): Promise<void> => {
    const data = await this.getUseCase.execute(packageId(res));
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.COURSE_PACKAGES_FETCHED, data);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const data = await this.updateUseCase.execute(packageId(res), res.locals.validatedData.body as UpdateCoursePackageDTO, actor(req));
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.COURSE_UPDATED, data);
  };

  activate = async (req: Request, res: Response): Promise<void> => {
    const data = await this.activateUseCase.execute(packageId(res), res.locals.validatedData.body as CoursePackageVersionDTO, actor(req));
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.COURSE_PACKAGE_ACTIVATED, data);
  };

  deactivate = async (req: Request, res: Response): Promise<void> => {
    const data = await this.deactivateUseCase.execute(packageId(res), res.locals.validatedData.body as CoursePackageVersionDTO, actor(req));
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.COURSE_PACKAGE_DEACTIVATED, data);
  };
}
