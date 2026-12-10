
import { describe, it, expect } from "vitest";

import { BcryptPasswordService } from "../../../../src/modules/auth/infrastructure/services/bcrypt-password.service.js";

import { ValidationError } from "../../../../src/shared/errors/index.js";

describe("BcryptPasswordService", () => {
  const passwordService = new BcryptPasswordService();

  const password = "DriveFlow@Test123";

  it("should hash a password successfully", async () => {
    const hash = await passwordService.hash(password);

    expect(hash).not.toBe(password);
    expect(hash).toHaveLength(60);
  });

  it("should validate the correct password", async () => {
    const hash = await passwordService.hash(password);

    const result = await passwordService.compare(
      password,
      hash,
    );

    expect(result).toBe(true);
  });

  it("should reject an incorrect password", async () => {
    const hash = await passwordService.hash(password);

    const result = await passwordService.compare(
      "IncorrectPassword",
      hash,
    );

    expect(result).toBe(false);
  });

  it("should generate different hashes for the same password", async () => {
    const firstHash = await passwordService.hash(password);

    const secondHash = await passwordService.hash(password);

    expect(firstHash).not.toBe(secondHash);
  });

  it("should accept a password containing exactly 72 bytes", async () => {
    const validPassword = "a".repeat(72);

    const hash = await passwordService.hash(validPassword);

    expect(hash).toHaveLength(60);
  });

  it("should reject passwords exceeding 72 bytes", async () => {
    const invalidPassword = "a".repeat(73);

    await expect(
      passwordService.hash(invalidPassword),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("should validate UTF-8 byte length", async () => {
    const invalidPassword = "😀".repeat(19);

    await expect(
      passwordService.hash(invalidPassword),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("should reject oversized passwords during comparison", async () => {
    const hash = await passwordService.hash(password);

    const result = await passwordService.compare(
      "a".repeat(73),
      hash,
    );

    expect(result).toBe(false);
  });
});
