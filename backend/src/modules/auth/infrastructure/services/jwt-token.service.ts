import jwt, { type JwtPayload } from "jsonwebtoken";

import {
    createHash,
    randomUUID,
} from "node:crypto";

import { JWT_CONFIG } from "../../../../config/jwt.config.js";

import {
    TokenType,
    ErrorMessage,
    ErrorCode,
    HttpStatusCode,
} from "../../../../shared/constants/enums/index.js";

import { AppError } from "../../../../shared/errors/index.js";

import type {
    ITokenService,
    ITokenPayload,
    IGeneratedToken,
} from "../../domain/services/token.service.interface.js";

export class JwtTokenService implements ITokenService {
    generateAccessToken(
        userId: string,
        sessionId: string
    ): IGeneratedToken {
        return this.generateToken(
            userId,
            sessionId,
            TokenType.ACCESS
        );
    }

    generateRefreshToken(
        userId: string,
        sessionId: string
    ): IGeneratedToken {
        return this.generateToken(
            userId,
            sessionId,
            TokenType.REFRESH
        );
    }

    verifyAccessToken(token: string): ITokenPayload {
        return this.verifyToken(
            token,
            TokenType.ACCESS
        );
    }

    verifyRefreshToken(token: string): ITokenPayload {
        return this.verifyToken(
            token,
            TokenType.REFRESH
        );
    }

    hashRefreshToken(token: string): string {
        return createHash("sha256")
            .update(token)
            .digest("hex");
    }

    private generateToken(
        userId: string,
        sessionId: string,
        type: TokenType
    ): IGeneratedToken {
        const config =
            type === TokenType.ACCESS
                ? JWT_CONFIG.ACCESS_TOKEN
                : JWT_CONFIG.REFRESH_TOKEN;

        const issuedAt = Math.floor(Date.now() / 1000);

        const token = jwt.sign(
            {
                sessionId,
                type,
                iat: issuedAt,
            },
            config.SECRET,
            {
                algorithm: JWT_CONFIG.ALGORITHM,
                issuer: JWT_CONFIG.ISSUER,
                audience: JWT_CONFIG.AUDIENCE,
                subject: userId,
                jwtid: randomUUID(),
                expiresIn: config.EXPIRES_IN,
            }
        );

        const expiresAt = new Date(
            (issuedAt + config.EXPIRES_IN) * 1000
        );

        return {
            token,
            expiresAt,
        };
    }

    private verifyToken(
        token: string,
        expectedType: TokenType
    ): ITokenPayload {
        const isAccessToken =
            expectedType === TokenType.ACCESS;

        const config = isAccessToken
            ? JWT_CONFIG.ACCESS_TOKEN
            : JWT_CONFIG.REFRESH_TOKEN;

        try {
            const decoded = jwt.verify(
                token,
                config.SECRET,
                {
                    algorithms: [JWT_CONFIG.ALGORITHM],
                    issuer: JWT_CONFIG.ISSUER,
                    audience: JWT_CONFIG.AUDIENCE,
                }
            );

            if (
                typeof decoded === "string" ||
                !this.isValidPayload(decoded, expectedType)
            ) {
                throw this.createInvalidTokenError(
                    expectedType
                );
            }

            return {
                userId: decoded.sub!,
                sessionId: decoded.sessionId,
                tokenId: decoded.jti!,
                type: expectedType,
            };
        } catch (error) {
            if (error instanceof jwt.TokenExpiredError) {
                throw new AppError(
                    isAccessToken
                        ? ErrorMessage.ACCESS_TOKEN_EXPIRED
                        : ErrorMessage.REFRESH_TOKEN_EXPIRED,

                    HttpStatusCode.UNAUTHORIZED,

                    isAccessToken
                        ? ErrorCode.ACCESS_TOKEN_EXPIRED
                        : ErrorCode.REFRESH_TOKEN_EXPIRED
                );
            }

            if (error instanceof AppError) {
                throw error;
            }

            throw this.createInvalidTokenError(
                expectedType
            );
        }
    }

    private isValidPayload(
        payload: JwtPayload,
        expectedType: TokenType
    ): boolean {
        return (
            typeof payload.sub === "string" &&
            payload.sub.length > 0 &&

            typeof payload.sessionId === "string" &&
            payload.sessionId.length > 0 &&

            typeof payload.jti === "string" &&
            payload.jti.length > 0 &&

            typeof payload.iat === "number" &&
            typeof payload.exp === "number" &&

            payload.type === expectedType
        );
    }

    private createInvalidTokenError(
        type: TokenType
    ): AppError {
        const isAccessToken =
            type === TokenType.ACCESS;

        return new AppError(
            isAccessToken
                ? ErrorMessage.INVALID_ACCESS_TOKEN
                : ErrorMessage.INVALID_REFRESH_TOKEN,

            HttpStatusCode.UNAUTHORIZED,

            isAccessToken
                ? ErrorCode.INVALID_ACCESS_TOKEN
                : ErrorCode.INVALID_REFRESH_TOKEN
        );
    }
}