import { createHash, randomBytes } from "node:crypto";

import { compareSha256Digests } from "../../../../infrastructure/security/sha256-digest.js";
import { ErrorMessage } from "../../../../shared/constants/enums/index.js";
import type {
  IGeneratedRegistrationCredential,
  IRegistrationCredentialService,
} from "../../domain/services/registration-credential.service.interface.js";

const CREDENTIAL_BYTES = 32;
const CREDENTIAL_LENGTH = 43;

function isRegistrationCredential(credential: string): boolean {
  return typeof credential === "string" && credential.length === CREDENTIAL_LENGTH &&
    !/[^a-zA-Z0-9_-]/.test(credential) &&
    Buffer.from(credential, "base64url").toString("base64url") === credential;
}

export class RegistrationCredentialService implements IRegistrationCredentialService {
  generate(): IGeneratedRegistrationCredential {
    const credential = randomBytes(CREDENTIAL_BYTES).toString("base64url");
    return { credential, credentialHash: this.hash(credential) };
  }

  hash(credential: string): string {
    if (!isRegistrationCredential(credential)) {
      throw new Error(ErrorMessage.INVALID_REQUEST);
    }

    return createHash("sha256").update(credential, "utf8").digest("hex");
  }

  verify(credential: string, expectedHash: string): boolean {
    return isRegistrationCredential(credential) && compareSha256Digests(this.hash(credential), expectedHash);
  }
}
