import { Router, type Request, type RequestHandler } from "express";
import { z } from "zod";
import { authMiddleware } from "../../../../middleware/auth.middleware.js";
import { roleMiddleware } from "../../../../middleware/role.middleware.js";
import { verificationMiddleware } from "../../../../middleware/verification.middleware.js";
import { UserRole, HttpStatusCode, SuccessMessage } from "../../../../shared/constants/enums/index.js";
import { UnauthorizedError, ValidationError } from "../../../../shared/errors/index.js";
import { sendSuccessResponse } from "../../../../shared/responses/index.js";
import type { AdmissionService } from "../../application/services/admission.service.js";

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ValidationError();
  return result.data;
}
export const admissionId = z.uuid();
export const studentId = z.string().regex(/^[a-f0-9]{24}$/);
export const revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const pagination = z.strictObject({ page: z.coerce.number().int().min(1).max(1000).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) });
export const actor = (req: Request) => {
  if (!req.auth) throw new UnauthorizedError();
  return { userId: req.auth.userId, sessionId: req.auth.sessionId, securityVersion: req.auth.securityVersion };
};
export const staffAccess: RequestHandler[] = [authMiddleware, roleMiddleware(UserRole.STAFF, UserRole.SUPER_ADMIN), verificationMiddleware];
export const adminAccess: RequestHandler[] = [authMiddleware, roleMiddleware(UserRole.SUPER_ADMIN), verificationMiddleware];

export function createAdmissionRouter(service: AdmissionService): Router {
  const router = Router();
  router.use("/admissions", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  router.get("/admissions", ...staffAccess, async (req, res) => {
    const query = parse(pagination, req.query);
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.DATA_FETCHED, await service.list(query.page, query.limit));
  });
  router.get("/admissions/:id", ...staffAccess, async (req, res) => {
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.DATA_FETCHED, await service.detail(parse(admissionId, req.params.id)));
  });
  router.post("/admissions/:id/review/start", ...staffAccess, async (req, res) => {
    const body = parse(z.strictObject({ revision }), req.body);
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.DATA_FETCHED, await service.review(parse(admissionId, req.params.id), body.revision, actor(req), "start"));
  });
  router.post("/admissions/:id/review/approve", ...staffAccess, async (req, res) => {
    const body = parse(z.strictObject({ revision }), req.body);
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.DATA_FETCHED, await service.review(parse(admissionId, req.params.id), body.revision, actor(req), "review"));
  });
  router.post("/admissions/:id/review/reject", ...staffAccess, async (req, res) => {
    const body = parse(z.strictObject({ revision, reason: z.string().trim().min(1).max(1000) }), req.body);
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.DATA_FETCHED, await service.review(parse(admissionId, req.params.id), body.revision, actor(req), "reject", body.reason));
  });
  router.post("/admissions/:id/reopen", ...adminAccess, async (req, res) => {
    const body = parse(z.strictObject({ revision, reason: z.string().trim().min(1).max(1000) }), req.body);
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.DATA_FETCHED, await service.review(parse(admissionId, req.params.id), body.revision, actor(req), "reopen", body.reason));
  });
  router.post("/admissions/legacy/:userId/terms", ...adminAccess, async (req, res) => {
    const body = parse(z.strictObject({ terms: z.unknown(), reason: z.string().trim().min(1).max(1000) }), req.body);
    sendSuccessResponse(res, HttpStatusCode.CREATED, SuccessMessage.DATA_FETCHED, await service.configureLegacy(parse(studentId, req.params.userId), body.terms, body.reason, actor(req)));
  });
  router.get("/students/me/admission", authMiddleware, roleMiddleware(UserRole.STUDENT), async (req, res) => {
    res.set("Cache-Control", "no-store");
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.DATA_FETCHED, await service.own(actor(req).userId));
  });
  return router;
}
