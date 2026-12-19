import "../../setup/integration-setup.js";

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";
import request, { type Response } from "supertest";
import app from "../../../src/app.js";
import { env } from "../../../src/config/env.config.js";
import { JWT_CONFIG } from "../../../src/config/jwt.config.js";
import { registerDependencies } from "../../../src/di/register-dependencies.js";
import { SessionModel } from "../../../src/modules/auth/infrastructure/models/session.model.js";
import { UserModel } from "../../../src/modules/auth/infrastructure/models/user.model.js";
import { SessionRepository } from "../../../src/modules/auth/infrastructure/repositories/session.repository.js";
import { JwtTokenService } from "../../../src/modules/auth/infrastructure/services/jwt-token.service.js";
import { RegistrationDraftSessionModel } from "../../../src/modules/students/infrastructure/models/registration-draft-session.model.js";
import { RegistrationCredentialService } from "../../../src/modules/students/infrastructure/services/registration-credential.service.js";
import { CookieName, HttpStatusCode, RegistrationDraftSessionScope, UserRole } from "../../../src/shared/constants/enums/index.js";
import { assertTestDatabase } from "../../setup/test-database.js";

const AUTH = `${env.API_PREFIX}/auth`;
const ORIGIN = new URL(env.CLIENT_URL).origin;
const PASSWORD = "Synthetic@Test123";
const NEW_PASSWORD = "Synthetic@New456";
const email = "session-test@example.com";
const tokenService = new JwtTokenService();

function cookiePair(response: Response, name: CookieName): string {
  const header = response.get("Set-Cookie");
  const cookies = Array.isArray(header) ? header : header ? [header] : [];
  const pair = cookies.find(cookie => cookie.startsWith(`${name}=`))?.split(";")[0];
  if (!pair) throw new Error("Expected authentication cookie was missing");
  return pair;
}

function tokenValue(pair: string): string {
  return pair.slice(pair.indexOf("=") + 1);
}

function credentials(response: Response) {
  expect(response.status).toBe(HttpStatusCode.OK);
  const refresh = cookiePair(response, CookieName.REFRESH_TOKEN);
  return {
    refresh,
    access: cookiePair(response, CookieName.ACCESS_TOKEN),
    sessionId: tokenService.verifyRefreshToken(tokenValue(refresh)).sessionId,
  };
}

async function createAccount() {
  const response = await request(app).post(`${AUTH}/register/student`).set("Origin", ORIGIN)
    .send({ email, password: PASSWORD });
  expect(response.status).toBe(HttpStatusCode.CREATED);
}

async function login() {
  return credentials(await request(app).post(`${AUTH}/login`).set("Origin", ORIGIN)
    .send({ email, password: PASSWORD }));
}

const refresh = (cookie: string) => request(app).post(`${AUTH}/refresh`).set("Origin", ORIGIN).set("Cookie", cookie);
const logout = (cookie: string) => request(app).post(`${AUTH}/logout`).set("Origin", ORIGIN).set("Cookie", cookie);
const me = (cookie: string) => request(app).get(`${AUTH}/me`).set("Cookie", cookie);

async function expectRevoked(sessionId: string) {
  const session = await SessionModel.findById(sessionId);
  expect(Boolean(session?.revokedAt)).toBe(true);
}

async function expectRejected(tokens: ReturnType<typeof credentials>) {
  expect((await refresh(tokens.refresh)).status).toBe(HttpStatusCode.UNAUTHORIZED);
  expect((await me(tokens.access)).status).toBe(HttpStatusCode.UNAUTHORIZED);
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

beforeAll(() => registerDependencies());

describe("Session-scoped revocation integration", () => {
  it("revokes persisted credentials on normal logout", async () => {
    await createAccount();
    const tokens = await login();
    expect((await logout(tokens.refresh)).status).toBe(HttpStatusCode.OK);
    await expectRevoked(tokens.sessionId);
    await expectRejected(tokens);
  });

  it("revokes the rotated session when the refresh response is lost and logout uses the original token", async () => {
    await createAccount();
    const original = await login();
    // The original browser cookie is retained while the server completes rotation.
    const rotated = credentials(await refresh(original.refresh));
    expect(rotated.sessionId).toBe(original.sessionId);
    expect((await refresh(original.refresh)).status).toBe(HttpStatusCode.UNAUTHORIZED);
    expect((await me(rotated.access)).status).toBe(HttpStatusCode.OK);
    expect((await logout(original.refresh)).status).toBe(HttpStatusCode.OK);
    await expectRevoked(original.sessionId);
    await expectRejected(rotated);
    expect((await me(original.access)).status).toBe(HttpStatusCode.UNAUTHORIZED);
  });

  it("rejects rotation when logout wins before the conditional refresh write", async () => {
    await createAccount();
    const original = await login();
    const reached = deferred(), release = deferred();
    const rotate = SessionRepository.prototype.rotateRefreshToken;
    vi.spyOn(SessionRepository.prototype, "rotateRefreshToken").mockImplementation(async function (this: SessionRepository, ...args) {
      reached.resolve();
      await release.promise;
      return rotate.apply(this, args);
    });
    const pending = refresh(original.refresh).then(response => response);
    try {
      await reached.promise;
      expect((await logout(original.refresh)).status).toBe(HttpStatusCode.OK);
    } finally { release.resolve(); }
    expect((await pending).status).toBe(HttpStatusCode.UNAUTHORIZED);
    await expectRevoked(original.sessionId);
  });

  it("revokes a rotated session even while the successful refresh response is still pending", async () => {
    await createAccount();
    const original = await login();
    const committed = deferred(), release = deferred();
    const rotate = SessionRepository.prototype.rotateRefreshToken;
    vi.spyOn(SessionRepository.prototype, "rotateRefreshToken").mockImplementation(async function (this: SessionRepository, ...args) {
      const result = await rotate.apply(this, args);
      committed.resolve();
      await release.promise;
      return result;
    });
    const pending = refresh(original.refresh).then(response => response);
    try {
      await committed.promise;
      expect((await logout(original.refresh)).status).toBe(HttpStatusCode.OK);
    } finally { release.resolve(); }
    const rotated = credentials(await pending);
    await expectRevoked(original.sessionId);
    await expectRejected(rotated);
  });

  it("permits exactly one of five concurrent rotations of the same token", async () => {
    await createAccount();
    const original = await login();
    const release = deferred();
    let arrivals = 0;
    const rotate = SessionRepository.prototype.rotateRefreshToken;
    vi.spyOn(SessionRepository.prototype, "rotateRefreshToken").mockImplementation(async function (this: SessionRepository, ...args) {
      arrivals++;
      if (arrivals === 5) release.resolve();
      await release.promise;
      return rotate.apply(this, args);
    });
    const responses = await Promise.all(Array.from({ length: 5 }, () => refresh(original.refresh).then(response => response)));
    expect(arrivals).toBe(5);
    expect(responses.filter(response => response.status === HttpStatusCode.OK)).toHaveLength(1);
    expect(responses.filter(response => response.status === HttpStatusCode.UNAUTHORIZED)).toHaveLength(4);
    const winner = responses.find(response => response.status === HttpStatusCode.OK);
    if (!winner) throw new Error("Expected one rotation winner");
    const rotated = credentials(winner);
    expect((await logout(original.refresh)).status).toBe(HttpStatusCode.OK);
    await expectRejected(rotated);
  });

  it("isolates independent devices and keeps duplicate logout idempotent", async () => {
    await createAccount();
    const first = await login();
    const other = await login();
    expect(first.sessionId === other.sessionId).toBe(false);
    const rotated = credentials(await refresh(first.refresh));
    expect((await logout(first.refresh)).status).toBe(HttpStatusCode.OK);
    const revokedAt = (await SessionModel.findById(first.sessionId))?.revokedAt?.getTime();
    expect(typeof revokedAt).toBe("number");
    expect((await logout(first.refresh)).status).toBe(HttpStatusCode.OK);
    expect((await SessionModel.findById(first.sessionId))?.revokedAt?.getTime()).toBe(revokedAt);
    await expectRejected(rotated);
    expect((await me(other.access)).status).toBe(HttpStatusCode.OK);
    expect((await refresh(other.refresh)).status).toBe(HttpStatusCode.OK);
  });

  it("does not revoke sessions using forged, malformed, expired or wrong-type JWTs", async () => {
    await createAccount();
    const tokens = await login();
    const payload = tokenService.verifyRefreshToken(tokenValue(tokens.refresh));
    const [header, claims, signature] = tokenValue(tokens.refresh).split(".");
    if (!header || !claims || !signature) throw new Error("Invalid test token shape");
    const forged = `${header}.${claims}.${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() - (JWT_CONFIG.REFRESH_TOKEN.EXPIRES_IN + 10) * 1000);
    let expired: string;
    try { expired = tokenService.generateRefreshToken(payload.userId, payload.sessionId).token; }
    finally { clock.mockRestore(); }
    for (const value of [forged, "not-a-jwt", expired, tokenValue(tokens.access)]) {
      expect((await logout(`${CookieName.REFRESH_TOKEN}=${value}`)).status).toBe(HttpStatusCode.OK);
      expect((await SessionModel.findById(tokens.sessionId))?.revokedAt).toBeNull();
    }
    expect((await me(tokens.access)).status).toBe(HttpStatusCode.OK);
  });

  it("rejects signed ownership mismatch and stale security-version revocation", async () => {
    await createAccount();
    const tokens = await login();
    const payload = tokenService.verifyRefreshToken(tokenValue(tokens.refresh));
    const wrongOwner = tokenService.generateRefreshToken(new Types.ObjectId().toString(), payload.sessionId);
    expect((await logout(`${CookieName.REFRESH_TOKEN}=${wrongOwner.token}`)).status).toBe(HttpStatusCode.OK);
    expect((await SessionModel.findById(tokens.sessionId))?.revokedAt).toBeNull();
    await UserModel.updateOne({ _id: payload.userId }, { $inc: { securityVersion: 1 } });
    expect((await logout(tokens.refresh)).status).toBe(HttpStatusCode.OK);
    expect((await SessionModel.findById(tokens.sessionId))?.revokedAt).toBeNull();
    await expectRejected(tokens);
  });

  it("enforces ownership, version and expiry in the atomic repository filter", async () => {
    await createAccount();
    const tokens = await login();
    const payload = tokenService.verifyRefreshToken(tokenValue(tokens.refresh));
    const repository = new SessionRepository();
    const session = await repository.findById(tokens.sessionId);
    if (!session) throw new Error("Expected active test session");

    expect(await repository.revokeVerifiedSession(
      tokens.sessionId, new Types.ObjectId().toString(), session.securityVersion, new Date(),
    )).toBe("not-active");
    expect(await repository.revokeVerifiedSession(
      tokens.sessionId, payload.userId, session.securityVersion + 1, new Date(),
    )).toBe("not-active");
    expect(await repository.revokeVerifiedSession(
      tokens.sessionId, payload.userId, session.securityVersion, session.expiresAt,
    )).toBe("not-active");
    expect((await SessionModel.findById(tokens.sessionId))?.revokedAt).toBeNull();
    expect((await me(tokens.access)).status).toBe(HttpStatusCode.OK);
  });

  it("preserves current-hash-only logout of unversioned legacy sessions", async () => {
    await createAccount();
    const tokens = await login();
    const rotated = credentials(await refresh(tokens.refresh));
    await SessionModel.updateOne({ _id: tokens.sessionId }, { $unset: { securityVersion: "" } });
    expect((await logout(tokens.refresh)).status).toBe(HttpStatusCode.OK);
    expect((await SessionModel.findById(tokens.sessionId))?.revokedAt).toBeNull();
    expect((await logout(rotated.refresh)).status).toBe(HttpStatusCode.OK);
    await expectRevoked(tokens.sessionId);
  });

  it("propagates a database failure without clearing cookies or reporting logout success", async () => {
    await createAccount();
    const tokens = await login();
    const spy = vi.spyOn(SessionRepository.prototype, "revokeVerifiedSession")
      .mockRejectedValueOnce(new Error("Synthetic database failure"));
    const response = await logout(tokens.refresh);
    expect(response.status).toBe(HttpStatusCode.INTERNAL_SERVER_ERROR);
    expect(response.body.success).toBe(false);
    expect(response.get("Set-Cookie")).toBeUndefined();
    spy.mockRestore();
    expect((await SessionModel.findById(tokens.sessionId))?.revokedAt).toBeNull();
    expect((await me(tokens.access)).status).toBe(HttpStatusCode.OK);
  });

  it("rejects cross-origin logout and preserves the independent restricted draft session", async () => {
    await createAccount();
    const tokens = await login();
    const credential = new RegistrationCredentialService().generate();
    const draft = await RegistrationDraftSessionModel.create({
      draftId: new Types.ObjectId(), credentialHash: credential.credentialHash,
      scope: RegistrationDraftSessionScope.SELF_REGISTRATION,
      expiresAt: new Date(Date.now() + 60_000), revokedAt: null, lastUsedAt: null,
    });
    const restrictedCookie = `${CookieName.REGISTRATION_DRAFT}=${credential.credential}`;
    expect((await logout(restrictedCookie)).status).toBe(HttpStatusCode.OK);
    expect((await SessionModel.findById(tokens.sessionId))?.revokedAt).toBeNull();
    expect((await request(app).post(`${AUTH}/logout`).set("Origin", "https://unauthorized.example.com")
      .set("Cookie", tokens.refresh)).status).toBe(HttpStatusCode.FORBIDDEN);
    const result = await logout(`${tokens.refresh}; ${restrictedCookie}`);
    expect(result.status).toBe(HttpStatusCode.OK);
    const headers = result.get("Set-Cookie") ?? [];
    expect(String(headers).includes(CookieName.REGISTRATION_DRAFT)).toBe(false);
    expect((await RegistrationDraftSessionModel.findById(draft.id))?.revokedAt).toBeNull();
    await expectRevoked(tokens.sessionId);
  });

  it("password change invalidates every device session and increments the security version", async () => {
    await createAccount();
    const first = await login();
    const other = await login();
    const response = await request(app).patch(`${AUTH}/change-password`).set("Origin", ORIGIN)
      .set("Cookie", first.access).send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
    expect(response.status).toBe(HttpStatusCode.OK);
    expect((await UserModel.findOne({ email }))?.securityVersion).toBe(2);
    for (const tokens of [first, other]) {
      await expectRevoked(tokens.sessionId);
      await expectRejected(tokens);
    }
  });

  it("admin reset script invalidates every admin session in the isolated database", async () => {
    assertTestDatabase();
    await createAccount();
    await UserModel.updateOne({ email }, { $set: { role: UserRole.SUPER_ADMIN } });
    const first = await login();
    const other = await login();
    try {
      await promisify(execFile)(process.execPath, ["--import", "tsx", "scripts/reset-admin-password.ts"], {
        cwd: process.cwd(),
        env: { ...process.env, NODE_ENV: "test", MONGODB_URI: env.MONGODB_URI, SUPER_ADMIN_EMAIL: email, SUPER_ADMIN_PASSWORD: NEW_PASSWORD },
        timeout: 12_000,
        windowsHide: true,
      });
    } catch {
      throw new Error("Isolated admin password reset script failed");
    }
    expect((await UserModel.findOne({ email }))?.securityVersion).toBe(2);
    for (const tokens of [first, other]) {
      await expectRevoked(tokens.sessionId);
      await expectRejected(tokens);
    }
  }, 15_000);
});
