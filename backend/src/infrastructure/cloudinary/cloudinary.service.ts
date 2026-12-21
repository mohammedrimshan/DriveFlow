import { v2 as cloudinary } from "cloudinary";
import { ErrorCode, ErrorMessage, HttpStatusCode } from "../../shared/constants/enums/index.js";
import { AppError } from "../../shared/errors/index.js";
import type { IPrivateReceiptStorage } from "../../modules/payments/domain/services/private-receipt-storage.interface.js";
import type { Receipt } from "../../modules/payments/domain/entities/payment.entity.js";
import type { PrivateCloudinaryConfig } from "./cloudinary.config.js";

function unavailable() { return new AppError(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE, HttpStatusCode.SERVICE_UNAVAILABLE, ErrorCode.EXTERNAL_SERVICE_UNAVAILABLE); }

export class CloudinaryReceiptStorage implements IPrivateReceiptStorage {
  constructor(config: PrivateCloudinaryConfig) {
    if (process.env.NODE_ENV === "test") throw unavailable();
    cloudinary.config({ cloud_name: config.cloudName, api_key: config.apiKey, api_secret: config.apiSecret, secure: true });
  }
  async upload(assetId: string, format: Receipt["format"], bytes: Buffer): Promise<void> {
    if (process.env.NODE_ENV === "test") throw unavailable();
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { reject(unavailable()); }, 15000);
      try {
        const stream = cloudinary.uploader.upload_stream({ public_id: assetId, resource_type: "image", type: "authenticated",
          overwrite: false, format, timeout: 15000 }, (error, result) => {
          clearTimeout(timer);
          if (error || !result || result.public_id !== assetId || result.type !== "authenticated" || result.resource_type !== "image" || result.format !== format) reject(unavailable());
          else resolve();
        });
        stream.on("error", () => { clearTimeout(timer); reject(unavailable()); });
        stream.end(bytes);
      } catch { clearTimeout(timer); reject(unavailable()); }
    });
  }
  retrievalUrl(assetId: string, format: Receipt["format"]): string {
    if (process.env.NODE_ENV === "test") throw unavailable();
    try {
      const url = cloudinary.utils.private_download_url(assetId, format, { resource_type: "image", type: "authenticated",
        attachment: true, expires_at: Math.floor(Date.now() / 1000) + 60 });
      if (new URL(url).protocol !== "https:") throw unavailable();
      return url;
    } catch { throw unavailable(); }
  }
}
