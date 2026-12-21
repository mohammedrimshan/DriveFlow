import { ErrorMessage } from "../../../../shared/constants/enums/index.js";
import type { IPrivateReceiptStorage } from "../../domain/services/private-receipt-storage.interface.js";
import type { Receipt } from "../../domain/entities/payment.entity.js";
export class FakeReceiptStorage implements IPrivateReceiptStorage {
  private readonly assets = new Map<string, Receipt["format"]>();
  constructor() { this.assertTest(); }
  private assertTest() { if (process.env.NODE_ENV !== "test") throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE); }
  async upload(id: string, format: Receipt["format"], _bytes: Buffer) { this.assertTest(); this.assets.set(id, format); }
  retrievalUrl(id: string, format: Receipt["format"]) {
    this.assertTest();
    if (this.assets.get(id) !== format) throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    return "https://receipt.invalid/private/" + encodeURIComponent(id);
  }
}
