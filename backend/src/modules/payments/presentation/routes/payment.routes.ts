import { Router } from "express";
import multer from "multer";
import { receiptUploadRateLimiter } from "../../../../middleware/rate-limit.middleware.js";
import { z } from "zod";
import { authMiddleware } from "../../../../middleware/auth.middleware.js";
import { roleMiddleware } from "../../../../middleware/role.middleware.js";
import { UserRole, PaymentMethod, HttpStatusCode, SuccessMessage } from "../../../../shared/constants/enums/index.js";
import { ValidationError } from "../../../../shared/errors/index.js";
import { sendSuccessResponse } from "../../../../shared/responses/index.js";
import { actor, adminAccess, staffAccess, admissionId, pagination, parse, revision } from "../../../admissions/presentation/routes/admission.routes.js";
import { MAX_RECEIPT_BYTES } from "../../domain/services/receipt-file-policy.js";
import type { PaymentService } from "../../application/services/payment.service.js";
import type { AdmissionService } from "../../../admissions/application/services/admission.service.js";

const fields = { amountMinor: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  method: z.enum([PaymentMethod.CASH, PaymentMethod.UPI]), paymentDate: z.iso.date(), receiptId: z.uuid(), operationId: z.uuid() };
const paymentSchema = z.strictObject(fields);
const correctionSchema = z.strictObject({ ...fields, expectedRevision: revision, reason: z.string().trim().min(1).max(1000) });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_RECEIPT_BYTES, files: 1, fields: 2, parts: 3, fieldSize: 100 } }).single("receipt");

export function createPaymentRouter(service: PaymentService, admissions: Pick<AdmissionService, "own" | "detail">): Router {
  const router = Router();
  router.use(["/admissions", "/payments", "/payment-receipts", "/students/me/payment-summary", "/students/me/payments"], (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  const uploadPurpose = z.strictObject({ purpose: z.enum(["PAYMENT", "CORRECTION"]) });
  router.post("/admissions/:id/payment-receipts", ...staffAccess, receiptUploadRateLimiter, async (req, _res, next) => {
    const { purpose } = parse(uploadPurpose, req.query);
    await service.authorizeUpload(parse(admissionId, req.params.id), purpose, actor(req));
    next();
  }, upload, async (req, res) => {
    const { purpose } = parse(uploadPurpose, req.query);
    const body = parse(z.strictObject({ operationId: z.uuid(), purpose: z.enum(["PAYMENT", "CORRECTION"]) }), req.body);
    if (body.purpose !== purpose) throw new ValidationError();
    if (!req.file) throw new ValidationError();
    sendSuccessResponse(res, HttpStatusCode.CREATED, SuccessMessage.DATA_FETCHED,
      await service.upload(parse(admissionId, req.params.id), body.operationId, body.purpose, actor(req), req.file.buffer));
  });
  router.post("/admissions/:id/payments", ...staffAccess, async (req, res) => {
    sendSuccessResponse(res, HttpStatusCode.CREATED, SuccessMessage.DATA_FETCHED,
      await service.confirm(parse(admissionId, req.params.id), parse(paymentSchema, req.body), actor(req)));
  });
  router.get("/admissions/:id/payments", ...staffAccess, async (req, res) => {
    const query = parse(pagination, req.query);
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.DATA_FETCHED, await service.list(parse(admissionId, req.params.id), query.page, query.limit));
  });
  router.get("/admissions/:id/payment-summary", ...staffAccess, async (req, res) => {
    const { profile: _profile, history: _history, ...summary } = await admissions.detail(parse(admissionId, req.params.id));
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.DATA_FETCHED, summary);
  });
  router.post("/payments/:id/corrections", ...adminAccess, async (req, res) => {
    sendSuccessResponse(res, HttpStatusCode.CREATED, SuccessMessage.DATA_FETCHED,
      await service.correct(parse(admissionId, req.params.id), parse(correctionSchema, req.body), actor(req)));
  });
  router.get("/payments/:id/corrections", ...adminAccess, async (req, res) => {
    const query = parse(pagination, req.query);
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.DATA_FETCHED, await service.correctionHistory(parse(admissionId, req.params.id), query.page, query.limit));
  });
  router.get("/payments/:id/receipt", authMiddleware, async (req, res) => {
    res.redirect(303, await service.retrievePayment(parse(admissionId, req.params.id), actor(req).userId));
  });
  router.get("/payment-receipts/:id", authMiddleware, async (req, res) => {
    res.redirect(303, await service.retrieve(parse(admissionId, req.params.id), actor(req).userId));
  });
  router.get("/students/me/payment-summary", authMiddleware, roleMiddleware(UserRole.STUDENT), async (req, res) => {
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.DATA_FETCHED, await admissions.own(actor(req).userId));
  });
  router.get("/students/me/payments", authMiddleware, roleMiddleware(UserRole.STUDENT), async (req, res) => {
    const query = parse(pagination, req.query);
    sendSuccessResponse(res, HttpStatusCode.OK, SuccessMessage.DATA_FETCHED, await service.own(actor(req).userId, query.page, query.limit));
  });
  return router;
}
