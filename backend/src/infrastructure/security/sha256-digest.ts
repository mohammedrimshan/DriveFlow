import { timingSafeEqual } from "node:crypto";

export function compareSha256Digests(actual: string, expected: unknown): boolean {
  if (typeof expected !== "string" || actual.length !== 64 || expected.length !== 64 ||
    /[^a-f0-9]/i.test(actual) || /[^a-f0-9]/i.test(expected)) {
    return false;
  }

  return timingSafeEqual(Buffer.from(actual, "hex"), Buffer.from(expected, "hex"));
}
