// Synthetic structural fixtures. They are not evidence of an actual payment.
export function jpegReceipt(size?: number): Buffer {
  const prefix = Buffer.from([255,216,255,192,0,11,8,0,1,0,1,1,1,17,0,255,218,0,8,1,1,0,0,63,0]);
  const suffix = Buffer.from([255,217]);
  return Buffer.concat([prefix, Buffer.alloc(size === undefined ? 1 : size - prefix.length - suffix.length), suffix]);
}

export const pngReceipt = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
pngReceipt.writeUInt32BE(0xefa2a75b, 52);
export const pdfReceipt = Buffer.from("%PDF-1.7\nxref\n0 1\n0000000000 65535 f \ntrailer\n<< /Size 1 >>\nstartxref\n9\n%%EOF");
