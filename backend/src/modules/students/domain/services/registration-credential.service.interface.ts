export interface IGeneratedRegistrationCredential {
  credential: string;
  credentialHash: string;
}

export interface IRegistrationCredentialService {
  generate(): IGeneratedRegistrationCredential;
  hash(credential: string): string;
}
