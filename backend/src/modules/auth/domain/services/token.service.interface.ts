import type {
  TokenType,
} from "../../../../shared/constants/enums/index.js";

export interface ITokenPayload {
  userId: string;
  sessionId: string;
  tokenId: string;
  type: TokenType;
}

export interface IGeneratedToken {
  token: string;
  expiresAt: Date;
}

export interface ITokenService {
  generateAccessToken(
    userId: string,
    sessionId: string
  ): IGeneratedToken;

  generateRefreshToken(
    userId: string,
    sessionId: string
  ): IGeneratedToken;

  verifyAccessToken(token: string): ITokenPayload;

  verifyRefreshToken(token: string): ITokenPayload;

  hashRefreshToken(token: string): string;
}