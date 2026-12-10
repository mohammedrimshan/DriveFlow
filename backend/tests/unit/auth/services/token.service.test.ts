
import {
  describe,
  it,
  expect,
  vi,
  afterEach,
} from "vitest";

import { randomUUID } from "node:crypto";

import { JwtTokenService } from "../../../../src/modules/auth/infrastructure/services/jwt-token.service.js";

import { JWT_CONFIG } from "../../../../src/config/jwt.config.js";

import {
  TokenType,
  ErrorCode,
  HttpStatusCode,
} from "../../../../src/shared/constants/enums/index.js";

describe("JwtTokenService", () => {
  const tokenService = new JwtTokenService();

  const userId = "507f1f77bcf86cd799439011";

  const sessionId = randomUUID();

  afterEach(() => {
    vi.useRealTimers();
  });

  it("should generate an access token", () => {
    const result = tokenService.generateAccessToken(
      userId,
      sessionId,
    );

    expect(typeof result.token).toBe("string");

    expect(result.token.split(".")).toHaveLength(3);

    expect(result.expiresAt.getTime()).toBeGreaterThan(
      Date.now(),
    );
  });

  it("should generate a refresh token", () => {
    const result = tokenService.generateRefreshToken(
      userId,
      sessionId,
    );

    expect(typeof result.token).toBe("string");

    expect(result.token.split(".")).toHaveLength(3);

    expect(result.expiresAt.getTime()).toBeGreaterThan(
      Date.now(),
    );
  });

  it("should verify an access token successfully", () => {
    const { token } =
      tokenService.generateAccessToken(
        userId,
        sessionId,
      );

    const payload =
      tokenService.verifyAccessToken(token);

    expect(payload).toMatchObject({
      userId,
      sessionId,
      type: TokenType.ACCESS,
    });

    expect(payload.tokenId).toBeTruthy();
  });

  it("should verify a refresh token successfully", () => {
    const { token } =
      tokenService.generateRefreshToken(
        userId,
        sessionId,
      );

    const payload =
      tokenService.verifyRefreshToken(token);

    expect(payload).toMatchObject({
      userId,
      sessionId,
      type: TokenType.REFRESH,
    });

    expect(payload.tokenId).toBeTruthy();
  });

  it("should generate unique token identifiers", () => {
    const first =
      tokenService.generateAccessToken(
        userId,
        sessionId,
      );

    const second =
      tokenService.generateAccessToken(
        userId,
        sessionId,
      );

    const firstPayload =
      tokenService.verifyAccessToken(first.token);

    const secondPayload =
      tokenService.verifyAccessToken(second.token);

    expect(firstPayload.tokenId).not.toBe(
      secondPayload.tokenId,
    );

    expect(first.token).not.toBe(second.token);
  });

  it("should reject an invalid access token", () => {
    expect(() =>
      tokenService.verifyAccessToken("invalid-token"),
    ).toThrow(
      expect.objectContaining({
        statusCode: HttpStatusCode.UNAUTHORIZED,
        errorCode: ErrorCode.INVALID_ACCESS_TOKEN,
      }),
    );
  });

  it("should reject an invalid refresh token", () => {
    expect(() =>
      tokenService.verifyRefreshToken("invalid-token"),
    ).toThrow(
      expect.objectContaining({
        statusCode: HttpStatusCode.UNAUTHORIZED,
        errorCode: ErrorCode.INVALID_REFRESH_TOKEN,
      }),
    );
  });

  it("should reject a refresh token as an access token", () => {
    const { token } =
      tokenService.generateRefreshToken(
        userId,
        sessionId,
      );

    expect(() =>
      tokenService.verifyAccessToken(token),
    ).toThrow(
      expect.objectContaining({
        errorCode: ErrorCode.INVALID_ACCESS_TOKEN,
      }),
    );
  });

  it("should reject an access token as a refresh token", () => {
    const { token } =
      tokenService.generateAccessToken(
        userId,
        sessionId,
      );

    expect(() =>
      tokenService.verifyRefreshToken(token),
    ).toThrow(
      expect.objectContaining({
        errorCode: ErrorCode.INVALID_REFRESH_TOKEN,
      }),
    );
  });

  it("should reject an expired access token", () => {
    vi.useFakeTimers();

    const { token } =
      tokenService.generateAccessToken(
        userId,
        sessionId,
      );

    vi.advanceTimersByTime(
      (JWT_CONFIG.ACCESS_TOKEN.EXPIRES_IN + 1) * 1000,
    );

    expect(() =>
      tokenService.verifyAccessToken(token),
    ).toThrow(
      expect.objectContaining({
        statusCode: HttpStatusCode.UNAUTHORIZED,
        errorCode: ErrorCode.ACCESS_TOKEN_EXPIRED,
      }),
    );
  });

  it("should reject an expired refresh token", () => {
    vi.useFakeTimers();

    const { token } =
      tokenService.generateRefreshToken(
        userId,
        sessionId,
      );

    vi.advanceTimersByTime(
      (JWT_CONFIG.REFRESH_TOKEN.EXPIRES_IN + 1) * 1000,
    );

    expect(() =>
      tokenService.verifyRefreshToken(token),
    ).toThrow(
      expect.objectContaining({
        statusCode: HttpStatusCode.UNAUTHORIZED,
        errorCode: ErrorCode.REFRESH_TOKEN_EXPIRED,
      }),
    );
  });

  it("should hash refresh tokens using SHA-256", () => {
    const { token } =
      tokenService.generateRefreshToken(
        userId,
        sessionId,
      );

    const hash =
      tokenService.hashRefreshToken(token);

    expect(hash).toMatch(/^[a-f0-9]{64}$/);

    expect(hash).not.toBe(token);
  });

  it("should generate the same hash for the same token", () => {
    const { token } =
      tokenService.generateRefreshToken(
        userId,
        sessionId,
      );

    expect(
      tokenService.hashRefreshToken(token),
    ).toBe(
      tokenService.hashRefreshToken(token),
    );
  });

  it("should generate different hashes for different tokens", () => {
    const first =
      tokenService.generateRefreshToken(
        userId,
        sessionId,
      );

    const second =
      tokenService.generateRefreshToken(
        userId,
        sessionId,
      );

    expect(
      tokenService.hashRefreshToken(first.token),
    ).not.toBe(
      tokenService.hashRefreshToken(second.token),
    );
  });
});
