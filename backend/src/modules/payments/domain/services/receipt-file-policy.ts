import { ValidationError } from "../../../../shared/errors/index.js";
import { ErrorMessage } from "../../../../shared/constants/enums/index.js";
import type { Receipt } from "../entities/payment.entity.js";
export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
// Bounded structural checks; no image decompression, PDF rendering or malware scanning.
function jpeg(bytes: Buffer): boolean {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let offset = 2;
  let frame = false;
  let scan = false;
  while (offset < bytes.length) {
    if (bytes[offset++] !== 0xff) return false;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xd9) return frame && scan && offset === bytes.length;
    if (offset + 2 > bytes.length || marker === 0 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) return false;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) return false;
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      if (length < 11 || !bytes.readUInt16BE(offset + 3) || !bytes.readUInt16BE(offset + 5) || length !== 8 + 3 * bytes[offset + 7]) return false;
      frame = true;
    }
    if (marker === 0xda) {
      if (!frame || length < 8 || length !== 6 + 2 * bytes[offset + 2]) return false;
      scan = true;
      offset += length;
      while (offset < bytes.length) {
        if (bytes[offset] !== 0xff) { offset++; continue; }
        const next = bytes[offset + 1];
        if (next === 0 || (next >= 0xd0 && next <= 0xd7)) { offset += 2; continue; }
        break;
      }
    } else offset += length;
  }
  return false;
}

function png(bytes: Buffer): boolean {
  if (!bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return false;
  let offset = 8;
  let data = false;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    if (length > bytes.length - offset - 12) return false;
    const type = bytes.subarray(offset + 4, offset + 8).toString("ascii");
    if (!/^[A-Za-z]{4}$/.test(type)) return false;
    const end = offset + 12 + length;
    let crc = 0xffffffff;
    for (let index = offset + 4; index < end - 4; index++) {
      crc ^= bytes[index];
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    if ((crc ^ 0xffffffff) >>> 0 !== bytes.readUInt32BE(end - 4)) return false;
    if (offset === 8 && (type !== "IHDR" || length !== 13 || !bytes.readUInt32BE(offset + 8) || !bytes.readUInt32BE(offset + 12))) return false;
    if (offset !== 8 && type === "IHDR") return false;
    if (type === "IDAT" && length) data = true;
    if (type === "IEND") return data && length === 0 && end === bytes.length;
    offset = end;
  }
  return false;
}

function pdf(bytes: Buffer): boolean {
  if (!/^%PDF-[12]\.\d(?:\r|\n)/.test(bytes.subarray(0, 10).toString("ascii"))) return false;
  const tail = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(bytes.subarray(-1024).toString("ascii"));
  if (!tail) return false;
  const offset = Number(tail[1]);
  if (!Number.isSafeInteger(offset) || offset < 9 || offset >= bytes.length) return false;
  return /^(?:xref\s|\d+\s+\d+\s+obj\b)/.test(bytes.subarray(offset, offset + 64).toString("ascii"));
}

export function validateReceiptFile(bytes: Buffer): Receipt["format"] {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_RECEIPT_BYTES) throw new ValidationError(ErrorMessage.INVALID_DOCUMENT);
  if (jpeg(bytes)) return "jpg";
  if (png(bytes)) return "png";
  if (pdf(bytes)) return "pdf";
  throw new ValidationError(ErrorMessage.INVALID_DOCUMENT);
}
