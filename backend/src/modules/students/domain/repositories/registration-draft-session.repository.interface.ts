import type { RegistrationDraftSessionScope } from "../../../../shared/constants/enums/index.js";
import type { IBaseRepository } from "../../../../shared/interfaces/base.repository.interface.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { IRegistrationDraftSession } from "../entities/registration-draft-session.entity.js";

export type CreateRegistrationDraftSessionData = Omit<
  IRegistrationDraftSession,
  "id" | "createdAt" | "updatedAt"
>;

export interface IMobileRegistrationSessionRepository extends Pick<IRegistrationDraftSessionRepository, "create" | "findActiveByCredentialHash" | "touchActive" | "revokeAllByDraftId"> {
  elevateMobile(session: IRegistrationDraftSession, replacementHash: string, now: Date, context: ITransactionContext): Promise<IRegistrationDraftSession | null>;
}

export interface IRegistrationDraftSessionRepository
  extends IBaseRepository<IRegistrationDraftSession, CreateRegistrationDraftSessionData> {
  create(
    data: CreateRegistrationDraftSessionData,
    context?: ITransactionContext,
  ): Promise<IRegistrationDraftSession>;

  findById(id: string, context?: ITransactionContext): Promise<IRegistrationDraftSession | null>;

  findActiveByCredentialHash(
    credentialHash: string,
    now: Date,
    context?: ITransactionContext,
  ): Promise<IRegistrationDraftSession | null>;

  // Serialize an authorized write against rotation or revocation of this credential.
  touchActive(
    session: IRegistrationDraftSession,
    now: Date,
    context: ITransactionContext,
  ): Promise<boolean>;

  // Require the current hash, scope, and an active session before replacing the credential.
  rotateAfterHandoff(
    condition: { id: string; currentCredentialHash: string; now: Date },
    replacement: {
      credentialHash: string;
      scope: RegistrationDraftSessionScope.STUDENT_REGISTRATION;
      expiresAt: Date;
    },
    context: ITransactionContext,
  ): Promise<IRegistrationDraftSession | null>;

  rotateAfterContactVerification(
    condition: { id: string; draftId: string; currentCredentialHash: string; now: Date },
    replacement: { credentialHash: string; expiresAt: Date },
    context: ITransactionContext,
  ): Promise<IRegistrationDraftSession | null>;

  revoke(id: string, revokedAt: Date, context?: ITransactionContext): Promise<void>;

  revokeAllByDraftId(
    draftId: string,
    revokedAt: Date,
    context: ITransactionContext,
  ): Promise<void>;
}
