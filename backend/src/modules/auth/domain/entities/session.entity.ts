export interface ISession {
  id: string;

  userId: string;

  refreshTokenHash: string;
  securityVersion: number;

  expiresAt: Date;
  revokedAt: Date | null;

  createdAt: Date;
  updatedAt: Date;
}
