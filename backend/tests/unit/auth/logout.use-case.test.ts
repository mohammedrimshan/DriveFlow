import { describe, expect, it, vi } from "vitest";
import { LogoutUseCase } from "../../../src/modules/auth/application/use-cases/logout.use-case.js";
import type { ISession } from "../../../src/modules/auth/domain/entities/session.entity.js";
import type { IUser } from "../../../src/modules/auth/domain/entities/user.entity.js";
import type { ISessionRepository } from "../../../src/modules/auth/domain/repositories/session.repository.interface.js";
import type { IUserRepository } from "../../../src/modules/auth/domain/repositories/user.repository.interface.js";
import type { ITokenService } from "../../../src/modules/auth/domain/services/token.service.interface.js";
import { AppError } from "../../../src/shared/errors/index.js";
import {
  AccountStatus, ErrorCode, ErrorMessage, HttpStatusCode, TokenType, UserRole, VerificationStatus,
} from "../../../src/shared/constants/enums/index.js";

const userId = "a".repeat(24);
const sessionId = "synthetic-session";
const now = new Date();
const session: ISession = {
  id: sessionId, userId, refreshTokenHash: "current-hash", securityVersion: 2,
  expiresAt: new Date(now.getTime() + 60_000), revokedAt: null, createdAt: now, updatedAt: now,
};
const user: IUser = {
  id: userId, email: "synthetic@example.com", phone: null, passwordHash: "synthetic-hash",
  securityVersion: 2, role: UserRole.STUDENT, accountStatus: AccountStatus.ACTIVE,
  verificationStatus: VerificationStatus.INCOMPLETE, isEmailVerified: false, isPhoneVerified: false,
  lastLoginAt: null, createdAt: now, updatedAt: now,
};

function fixture() {
  const sessions = {
    create: vi.fn<ISessionRepository["create"]>(),
    findById: vi.fn<ISessionRepository["findById"]>().mockResolvedValue(session),
    rotateRefreshToken: vi.fn<ISessionRepository["rotateRefreshToken"]>(),
    revokeByRefreshToken: vi.fn<ISessionRepository["revokeByRefreshToken"]>().mockResolvedValue("revoked"),
    revokeVerifiedSession: vi.fn<ISessionRepository["revokeVerifiedSession"]>().mockResolvedValue("revoked"),
    revokeAllByUserId: vi.fn<ISessionRepository["revokeAllByUserId"]>(),
  } satisfies ISessionRepository;
  const users = {
    create: vi.fn<IUserRepository["create"]>(),
    findById: vi.fn<IUserRepository["findById"]>().mockResolvedValue(user),
    findByEmail: vi.fn<IUserRepository["findByEmail"]>(),
    findByVerifiedStudentPhone: vi.fn<IUserRepository["findByVerifiedStudentPhone"]>(),
    createVerifiedSelfRegisteredStudent: vi.fn<IUserRepository["createVerifiedSelfRegisteredStudent"]>(),
    registrationContactsAvailable: vi.fn<IUserRepository["registrationContactsAvailable"]>(),
    updatePasswordHash: vi.fn<IUserRepository["updatePasswordHash"]>(),
    updateLastLogin: vi.fn<IUserRepository["updateLastLogin"]>(),
    replaceVerifiedStudentPhone: vi.fn<IUserRepository["replaceVerifiedStudentPhone"]>(),
    setStudentAccountStatus: vi.fn<IUserRepository["setStudentAccountStatus"]>(),
  } satisfies IUserRepository;
  const tokens = {
    verifyRefreshToken: vi.fn<ITokenService["verifyRefreshToken"]>().mockReturnValue({
      userId, sessionId, tokenId: "synthetic-jti", type: TokenType.REFRESH,
    }),
    hashRefreshToken: vi.fn<ITokenService["hashRefreshToken"]>().mockReturnValue("legacy-hash"),
    verifyAccessToken: vi.fn<ITokenService["verifyAccessToken"]>(),
    generateAccessToken: vi.fn<ITokenService["generateAccessToken"]>(),
    generateRefreshToken: vi.fn<ITokenService["generateRefreshToken"]>(),
  } satisfies ITokenService;
  return { sessions, users, tokens, logout: new LogoutUseCase(sessions, tokens, users) };
}

describe("Logout session-scoped authorization", () => {
  it.each(["current", "obsolete"])("revokes the verified session for a %s refresh JWT", async (token) => {
    const f = fixture();
    expect(await f.logout.execute(token)).toBe("revoked");
    expect(f.tokens.verifyRefreshToken).toHaveBeenCalledWith(token);
    expect(f.sessions.revokeVerifiedSession).toHaveBeenCalledWith(sessionId, userId, 2, expect.any(Date));
    expect(f.tokens.hashRefreshToken).not.toHaveBeenCalled();
    expect(f.sessions.rotateRefreshToken).not.toHaveBeenCalled();
    expect(f.tokens.generateAccessToken).not.toHaveBeenCalled();
    expect(f.tokens.generateRefreshToken).not.toHaveBeenCalled();
  });

  it("preserves current-hash cleanup for legacy sessions", async () => {
    const f = fixture();
    f.sessions.findById.mockResolvedValue(null);
    expect(await f.logout.execute("legacy")).toBe("revoked");
    expect(f.sessions.revokeByRefreshToken).toHaveBeenCalledWith(sessionId, userId, "legacy-hash", expect.any(Date));
    expect(f.sessions.revokeVerifiedSession).not.toHaveBeenCalled();
    expect(f.users.findById).not.toHaveBeenCalled();
  });

  it("returns inactive when no refresh credential is supplied", async () => {
    const f = fixture();
    expect(await f.logout.execute()).toBe("not-active");
    expect(f.tokens.verifyRefreshToken).not.toHaveBeenCalled();
    expect(f.sessions.findById).not.toHaveBeenCalled();
  });

  it.each([ErrorCode.INVALID_REFRESH_TOKEN, ErrorCode.REFRESH_TOKEN_EXPIRED])(
    "ignores rejected JWTs without repository operations (%s)", async (code) => {
      const f = fixture();
      f.tokens.verifyRefreshToken.mockImplementation(() => {
        throw new AppError(ErrorMessage.INVALID_REFRESH_TOKEN, HttpStatusCode.UNAUTHORIZED, code);
      });
      expect(await f.logout.execute("rejected")).toBe("not-active");
      expect(f.sessions.findById).not.toHaveBeenCalled();
      expect(f.sessions.revokeByRefreshToken).not.toHaveBeenCalled();
      expect(f.sessions.revokeVerifiedSession).not.toHaveBeenCalled();
    },
  );

  it.each([
    { ...session, userId: "b".repeat(24) },
    { ...session, expiresAt: new Date(0) },
    { ...session, revokedAt: now },
  ])("rejects a mismatched, expired or revoked session", async (candidate) => {
    const f = fixture();
    f.sessions.findById.mockResolvedValue(candidate);
    expect(await f.logout.execute("verified")).toBe("not-active");
    expect(f.sessions.revokeVerifiedSession).not.toHaveBeenCalled();
    expect(f.sessions.revokeByRefreshToken).not.toHaveBeenCalled();
  });

  it.each([null, { ...user, securityVersion: 3 }])("rejects missing users or stale security versions", async (candidate) => {
    const f = fixture();
    f.users.findById.mockResolvedValue(candidate);
    expect(await f.logout.execute("verified")).toBe("not-active");
    expect(f.sessions.revokeVerifiedSession).not.toHaveBeenCalled();
    expect(f.sessions.revokeByRefreshToken).not.toHaveBeenCalled();
  });

  it("returns the atomic revocation outcome when another request wins", async () => {
    const f = fixture();
    f.sessions.revokeVerifiedSession.mockResolvedValue("not-active");
    expect(await f.logout.execute("verified")).toBe("not-active");
  });

  it.each(["findById", "revokeVerifiedSession"] as const)("propagates database failure in %s", async (method) => {
    const f = fixture();
    const error = new Error("Synthetic database failure");
    f.sessions[method].mockRejectedValue(error);
    await expect(f.logout.execute("verified")).rejects.toBe(error);
  });

  it("propagates user lookup and legacy revocation failures", async () => {
    const f = fixture();
    const error = new Error("Synthetic database failure");
    f.users.findById.mockRejectedValue(error);
    await expect(f.logout.execute("verified")).rejects.toBe(error);
    f.sessions.findById.mockResolvedValue(null);
    f.sessions.revokeByRefreshToken.mockRejectedValue(error);
    await expect(f.logout.execute("verified")).rejects.toBe(error);
  });
});
