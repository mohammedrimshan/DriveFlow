import type { IPostalDetails } from "../../domain/entities/postal-details.entity.js";

import { POSTAL_API_CONFIG } from "../constants/external-api.constants.js";

interface IPostalCacheEntry {
  data: IPostalDetails;
  expiresAt: number;
}

export class PostalCache {
  private readonly entries =
    new Map<string, IPostalCacheEntry>();

  constructor(
    private readonly ttlMs: number =
      POSTAL_API_CONFIG.CACHE_TTL_MS,

    private readonly maxEntries: number =
      POSTAL_API_CONFIG.MAX_CACHE_ENTRIES,
  ) {
    if (
      !Number.isSafeInteger(this.ttlMs) ||
      this.ttlMs <= 0
    ) {
      throw new Error("Invalid postal cache TTL");
    }

    if (
      !Number.isSafeInteger(this.maxEntries) ||
      this.maxEntries <= 0
    ) {
      throw new Error(
        "Invalid postal cache capacity",
      );
    }
  }

  // ==============================
  // Retrieve cached postal details
  // ==============================

  public get(
    pincode: string,
  ): IPostalDetails | null {
    const entry = this.entries.get(pincode);

    if (!entry) {
      return null;
    }

    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(pincode);

      return null;
    }

    // Move the accessed entry to the end
    // of the Map for LRU ordering.

    this.entries.delete(pincode);

    this.entries.set(pincode, entry);

    return structuredClone(entry.data);
  }

  // ==============================
  // Store postal details
  // ==============================

  public set(
    pincode: string,
    data: IPostalDetails,
  ): void {
    const now = Date.now();

    this.removeExpiredEntries(now);

    this.entries.delete(pincode);

    while (
      this.entries.size >= this.maxEntries
    ) {
      const oldestKey =
        this.entries.keys().next().value;

      if (oldestKey === undefined) {
        break;
      }

      this.entries.delete(oldestKey);
    }

    this.entries.set(pincode, {
      data: structuredClone(data),
      expiresAt: now + this.ttlMs,
    });
  }

  // ==============================
  // Remove expired cache entries
  // ==============================

  private removeExpiredEntries(
    now: number,
  ): void {
    for (const [pincode, entry] of this.entries) {
      if (entry.expiresAt <= now) {
        this.entries.delete(pincode);
      }
    }
  }
}