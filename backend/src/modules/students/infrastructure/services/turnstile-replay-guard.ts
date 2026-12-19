import { TURNSTILE_CONFIG } from "../../../../config/turnstile.config.js";

export interface ITurnstileReplayGuard {
  readonly scope: "process" | "shared";
  // Atomically reserve the digest within the configured scope. Never evict an unexpired claim.
  claim(tokenDigest: string, expiresAt: Date): Promise<boolean>;
}

class LocalTurnstileReplayGuard implements ITurnstileReplayGuard {
  readonly scope = "process";
  private readonly claims = new Map<string, number>();

  async claim(tokenDigest: string, expiresAt: Date): Promise<boolean> {
    const now = Date.now();
    for (const [digest, expiry] of this.claims) {
      if (expiry <= now) this.claims.delete(digest);
    }
    if (this.claims.has(tokenDigest)) return false;
    if (this.claims.size >= TURNSTILE_CONFIG.LOCAL_REPLAY_LIMIT) {
      throw new Error("Turnstile replay guard capacity exceeded");
    }
    this.claims.set(tokenDigest, expiresAt.getTime());
    return true;
  }
}

export const localTurnstileReplayGuard: ITurnstileReplayGuard = new LocalTurnstileReplayGuard();
