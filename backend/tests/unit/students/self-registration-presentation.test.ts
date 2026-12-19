import "reflect-metadata";
import cookieParser from "cookie-parser";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { env } from "../../../src/config/env.config.js";
import { diContainer } from "../../../src/di/container.js";
import { DI_TOKENS } from "../../../src/di/tokens.js";
import { authMiddleware } from "../../../src/middleware/auth.middleware.js";
import { errorMiddleware } from "../../../src/middleware/error.middleware.js";
import { createMasterDataRouter } from "../../../src/modules/master-data/presentation/routes/master-data.routes.js";
import type { ISelfRegistrationAccess, SelfRegistrationAccessService } from "../../../src/modules/students/application/services/self-registration-access.js";
import type { ISelfRegistrationUseCases } from "../../../src/modules/students/presentation/controllers/self-registration.controller.js";
import { allowRegistrationMasterData } from "../../../src/modules/students/presentation/middleware/registration-draft.middleware.js";
import { createSelfRegistrationRouter } from "../../../src/modules/students/presentation/routes/self-registration.routes.js";
import {
  addressesStepSchema, personalDetailsStepSchema, vehicleClassesStepSchema,
} from "../../../src/modules/students/presentation/validators/self-registration.validator.js";
import { CookieName, OtpChannel, RegistrationDraftSessionScope } from "../../../src/shared/constants/enums/index.js";
import { UnauthorizedError } from "../../../src/shared/errors/index.js";

const api = env.API_PREFIX;
const drafts = api + "/students/drafts";
const current = drafts + "/current";
const contactCredential = "synthetic-contact-credential";
const elevatedCredential = "synthetic-elevated-credential";
const cookie = (value: string) => CookieName.REGISTRATION_DRAFT + "=" + value;
const emailId = "a".repeat(24);
const smsId = "b".repeat(24);
const verification = { revision: 1, email: { challengeId: emailId, otp: "012345" }, sms: { challengeId: smsId, otp: "654321" } };

function fixture() {
  const draft = { id: "c".repeat(24), revision: 1, expiresAt: new Date(Date.now() + 60_000), contactsVerified: false };
  const elevated = { ...draft, revision: 2, contactsVerified: true, captchaBinding: "opaque-binding" };
  const load = vi.fn<SelfRegistrationAccessService["load"]>(async (credential) => {
    if (credential !== contactCredential && credential !== elevatedCredential) throw new UnauthorizedError();
    return {
      draft: { id: draft.id },
      session: { scope: credential === contactCredential
        ? RegistrationDraftSessionScope.SELF_REGISTRATION
        : RegistrationDraftSessionScope.CONTACT_VERIFIED_REGISTRATION },
    } as ISelfRegistrationAccess;
  });
  const useCases = {
    create: { execute: vi.fn<ISelfRegistrationUseCases["create"]["execute"]>()
      .mockResolvedValue({ credential: contactCredential, draft }) },
    get: { execute: vi.fn<ISelfRegistrationUseCases["get"]["execute"]>()
      .mockImplementation(async (credential) => credential === elevatedCredential ? elevated : draft) },
    otp: {
      sendContacts: vi.fn<ISelfRegistrationUseCases["otp"]["sendContacts"]>(),
      resendContact: vi.fn<ISelfRegistrationUseCases["otp"]["resendContact"]>(),
      verifyContacts: vi.fn<ISelfRegistrationUseCases["otp"]["verifyContacts"]>().mockResolvedValue({
        complete: true, credential: elevatedCredential, draft: elevated,
      }),
    },
    save: { execute: vi.fn<ISelfRegistrationUseCases["save"]["execute"]>().mockResolvedValue(elevated) },
    activate: { execute: vi.fn<ISelfRegistrationUseCases["activate"]["execute"]>()
      .mockResolvedValue({ activated: true, loginRequired: true }) },
  };
  const app = express();
  app.use(express.json(), cookieParser());
  app.use(api, createSelfRegistrationRouter(useCases, { load }));
  app.use(api + "/master-data", createMasterDataRouter(allowRegistrationMasterData({ load })));
  app.get("/normal-auth", authMiddleware, (_req, res) => { res.sendStatus(204); });
  app.use(errorMiddleware);
  return { app, draft, elevated, load, useCases };
}

describe("self-registration presentation", () => {
  it("requires CSRF on writes and rejects unknown fields and malformed payloads", async () => {
    const { app, useCases } = fixture();
    const data = { email: "student@example.com", phone: "9876543210" };
    await request(app).post(drafts).send(data).expect(403);
    await request(app).post(drafts).set("Origin", env.CLIENT_URL).send({ ...data, isEmailVerified: true }).expect(400);
    await request(app).post(current + "/contacts/verify").set("Origin", env.CLIENT_URL)
      .set("Cookie", cookie(contactCredential)).send({ ...verification, email: { challengeId: "invalid", otp: "12345" } })
      .expect(400);
    await request(app).post(current + "/contacts/send").set("Origin", env.CLIENT_URL)
      .set("Cookie", cookie(contactCredential)).send({ revision: "1" }).expect(400);
    expect(useCases.create.execute).not.toHaveBeenCalled();
    expect(useCases.otp.verifyContacts).not.toHaveBeenCalled();
    expect(useCases.otp.sendContacts).not.toHaveBeenCalled();
    expect(personalDetailsStepSchema.safeParse({ revision: 1, personalDetails: { email: data.email } }).success).toBe(false);
    expect(addressesStepSchema.safeParse({ revision: 1, permanent: { sameAsPresentAddress: true, address: {} } }).success)
      .toBe(false);
    expect(vehicleClassesStepSchema.safeParse({ revision: 0.5, selectedVehicleClassIds: [emailId] }).success).toBe(false);
  });

  it("rejects missing, invalid and wrong-scope registration credentials", async () => {
    const { app, useCases } = fixture();
    await request(app).get(current).set("Authorization", "Bearer " + contactCredential).expect(401);
    await request(app).get(current).set("Cookie", cookie("bad")).expect(401);
    await request(app).put(current + "/vehicle-classes").set("Origin", env.CLIENT_URL)
      .set("Cookie", cookie(contactCredential)).send({ revision: 1, selectedVehicleClassIds: [emailId] }).expect(403);
    await request(app).post(current + "/contacts/send").set("Origin", env.CLIENT_URL)
      .set("Cookie", cookie(elevatedCredential)).send({ revision: 1 }).expect(403);
    await request(app).get("/normal-auth").set("Cookie", cookie(elevatedCredential)).expect(401);
    expect(useCases.save.execute).not.toHaveBeenCalled();
  });

  it("creates, rotates and clears the restricted cookie and limits binding exposure", async () => {
    const { app, useCases } = fixture();
    const created = await request(app).post(drafts).set("Origin", env.CLIENT_URL)
      .send({ email: " STUDENT@example.com ", phone: "+91 98765-43210" }).expect(201);
    expect(useCases.create.execute).toHaveBeenCalledWith({ email: "student@example.com", phone: "+919876543210" });
    const issued = String(created.headers["set-cookie"]);
    expect(issued).toContain(cookie(contactCredential));
    expect(issued).toContain("HttpOnly");
    expect(issued).toContain("SameSite=Lax");
    expect(issued).toContain("Path=" + api);
    expect(Number(/Max-Age=(\d+)/.exec(issued)?.[1])).toBeGreaterThan(0);
    expect(Number(/Max-Age=(\d+)/.exec(issued)?.[1])).toBeLessThanOrEqual(60);
    expect(created.text).not.toContain(contactCredential);
    expect(created.headers["cache-control"]).toBe("no-store");

    const contact = await request(app).get(current).set("Cookie", cookie(contactCredential)).expect(200);
    expect(contact.body.data).not.toHaveProperty("captchaBinding");
    const verified = await request(app).post(current + "/contacts/verify").set("Origin", env.CLIENT_URL)
      .set("Cookie", cookie(contactCredential)).send(verification).expect(200);
    expect(String(verified.headers["set-cookie"])).toContain(cookie(elevatedCredential));
    expect(verified.body.data.draft.captchaBinding).toBe("opaque-binding");
    expect(verified.text).not.toContain(elevatedCredential);

    const activated = await request(app).post(current + "/activate").set("Origin", env.CLIENT_URL)
      .set("Cookie", cookie(elevatedCredential))
      .send({ revision: 2, password: "Sample-password1!", passwordConfirmation: "Sample-password1!", captchaToken: "widget" })
      .expect(201);
    const cleared = String(activated.headers["set-cookie"]);
    expect(cleared).toContain(cookie("") + ";");
    expect(cleared).toContain("Path=" + api);
    expect(cleared).toContain("HttpOnly");
    expect(cleared).toContain("SameSite=Lax");
    expect(activated.body.data).toEqual({ activated: true, loginRequired: true });
  });

  it("returns independent delivery and verification states without leaking internal metadata", async () => {
    const { app, useCases } = fixture();
    const email = { challengeId: emailId, channel: OtpChannel.EMAIL, delivery: "accepted", otpHash: "never-expose" } as const;
    useCases.otp.sendContacts.mockResolvedValue({ email, sms: { channel: OtpChannel.SMS, delivery: "failed" } });
    useCases.otp.verifyContacts.mockResolvedValue({ complete: false, emailVerified: true, smsVerified: false });
    useCases.otp.resendContact.mockResolvedValue({ channel: OtpChannel.SMS, delivery: "accepted", challengeId: smsId });
    const sent = await request(app).post(current + "/contacts/send").set("Origin", env.CLIENT_URL)
      .set("X-Forwarded-For", "192.0.2.1").set("Cookie", cookie(contactCredential)).send({ revision: 1 }).expect(200);
    expect(sent.body.data).toEqual({
      email: { challengeId: emailId, channel: OtpChannel.EMAIL, delivery: "accepted" },
      sms: { channel: OtpChannel.SMS, delivery: "failed" },
    });
    expect(useCases.otp.sendContacts.mock.calls[0]?.[2]).not.toBe("192.0.2.1");

    const partial = await request(app).post(current + "/contacts/verify").set("Origin", env.CLIENT_URL)
      .set("Cookie", cookie(contactCredential)).send(verification).expect(200);
    expect(partial.body.data).toEqual({ complete: false, emailVerified: true, smsVerified: false });
    expect(partial.headers["set-cookie"]).toBeUndefined();
    await request(app).post(api + "/otp/resend").set("Origin", env.CLIENT_URL)
      .set("Cookie", cookie(contactCredential)).send({ revision: 1, challengeId: smsId, channel: "sms" }).expect(400);
    await request(app).post(api + "/otp/resend").set("Origin", env.CLIENT_URL)
      .set("Cookie", cookie(contactCredential)).send({ revision: 1, challengeId: smsId }).expect(200);
    expect(useCases.otp.resendContact).toHaveBeenCalledWith(contactCredential, 1, smsId, expect.any(String));
  });

  it("allows elevated sessions to read registration lookups and blocks administration", async () => {
    diContainer.registerInstance(DI_TOKENS.MASTER_DATA.GET_GENDER_OPTIONS_USE_CASE, { execute: () => [] });
    const { app } = fixture();
    const masterData = api + "/master-data";
    await request(app).get(masterData + "/genders").expect(401);
    await request(app).get(masterData + "/genders").set("Cookie", cookie(contactCredential)).expect(403);
    await request(app).get(masterData + "/genders").set("Cookie", cookie(elevatedCredential)).expect(200);
    await request(app).get(masterData + "/admin/options").set("Cookie", cookie(elevatedCredential)).expect(401);
  });
});
