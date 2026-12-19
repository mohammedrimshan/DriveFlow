export function isSecurityVersion(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export function matchesSecurityVersion(sessionVersion: unknown, userVersion: unknown): boolean {
  return isSecurityVersion(sessionVersion) && sessionVersion === userVersion;
}
