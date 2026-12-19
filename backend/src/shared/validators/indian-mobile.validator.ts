export const INDIAN_MOBILE_INPUT_PATTERN = /^(?:\+91(?: +| *- *)?)?[6-9](?:(?: +| *- *)?[0-9]){9}$/;
export const CANONICAL_INDIAN_MOBILE_PATTERN = /^\+91[6-9][0-9]{9}$/;

export function normalizeIndianMobile(value: unknown): string | null {
  if (typeof value !== "string" || /[^0-9+ -]/.test(value)) {
    return null;
  }

  const input = value.trim();
  // Only allow separators between digit groups and after the explicit +91 prefix.
  if (!INDIAN_MOBILE_INPUT_PATTERN.test(input)) {
    return null;
  }

  const compact = input.replace(/[ -]/g, "");
  return compact.startsWith("+91") ? compact : `+91${compact}`;
}
