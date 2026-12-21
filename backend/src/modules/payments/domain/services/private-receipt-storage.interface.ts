import type { Receipt } from "../entities/payment.entity.js";
export interface IPrivateReceiptStorage {
  upload(assetId: string, format: Receipt["format"], bytes: Buffer): Promise<void>;
  retrievalUrl(assetId: string, format: Receipt["format"]): string;
}
