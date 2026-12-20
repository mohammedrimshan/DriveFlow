import { Types, type QueryFilter } from "mongoose";

import { getMongoSession, requireMongoTransactionSession } from "../../../../infrastructure/database/mongodb/mongo-transaction-context.js";
import { ErrorMessage, RegistrationDraftSessionScope } from "../../../../shared/constants/enums/index.js";
import { ValidationError } from "../../../../shared/errors/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { IRegistrationDraftSession } from "../../domain/entities/registration-draft-session.entity.js";
import type {
  CreateRegistrationDraftSessionData,
  IRegistrationDraftSessionRepository,
  IMobileRegistrationSessionRepository,
} from "../../domain/repositories/registration-draft-session.repository.interface.js";
import { RegistrationDraftSessionMapper } from "../mappers/registration-draft-session.mapper.js";
import {
  RegistrationDraftSessionModel,
  type IRegistrationDraftSessionModel,
} from "../models/registration-draft-session.model.js";

type RotationCondition = Parameters<IRegistrationDraftSessionRepository["rotateAfterHandoff"]>[0];
type Rotation = Parameters<IRegistrationDraftSessionRepository["rotateAfterHandoff"]>[1];
type ContactRotationCondition = Parameters<IRegistrationDraftSessionRepository["rotateAfterContactVerification"]>[0];
type CredentialReplacement = Parameters<IRegistrationDraftSessionRepository["rotateAfterContactVerification"]>[1];

export class RegistrationDraftSessionRepository implements IRegistrationDraftSessionRepository, IMobileRegistrationSessionRepository {
  async create(
    data: CreateRegistrationDraftSessionData, context?: ITransactionContext,
  ): Promise<IRegistrationDraftSession> {
    const session = getMongoSession(context, RegistrationDraftSessionModel.db);
    if (data.scope === RegistrationDraftSessionScope.MOBILE_VERIFICATION || data.scope === RegistrationDraftSessionScope.MOBILE_VERIFIED_REGISTRATION) {
      if (!context || data.scope !== RegistrationDraftSessionScope.MOBILE_VERIFICATION || data.revokedAt !== null || !/^[a-f0-9]{64}$/.test(data.credentialHash)) throw new ValidationError();
      requireMongoTransactionSession(context, RegistrationDraftSessionModel.db);
    }
    const now = new Date();
    const document = new RegistrationDraftSessionModel(RegistrationDraftSessionMapper.toPersistence({
      ...data, id: new Types.ObjectId().toHexString(), createdAt: now, updatedAt: now,
    }));
    return RegistrationDraftSessionMapper.toEntity(await document.save({ session }));
  }

  findById(id: string, context?: ITransactionContext): Promise<IRegistrationDraftSession | null> {
    return this.find({ _id: new Types.ObjectId(id) }, context);
  }

  findActiveByCredentialHash(
    credentialHash: string, now: Date, context?: ITransactionContext,
  ): Promise<IRegistrationDraftSession | null> {
    return this.find({ credentialHash, revokedAt: null, expiresAt: { $gt: now } }, context);
  }

  async touchActive(
    session: IRegistrationDraftSession, now: Date, context: ITransactionContext,
  ): Promise<boolean> {
    const lastUsedAt = new Date(Math.max(now.getTime(), (session.lastUsedAt?.getTime() ?? 0) + 1));
    const result = await RegistrationDraftSessionModel.updateOne({
      _id: new Types.ObjectId(session.id),
      draftId: new Types.ObjectId(session.draftId),
      credentialHash: session.credentialHash,
      scope: session.scope,
      revokedAt: null,
      expiresAt: { $gt: now },
      lastUsedAt: session.lastUsedAt,
    }, { $set: { lastUsedAt } }, { runValidators: true })
      .session(requireMongoTransactionSession(context, RegistrationDraftSessionModel.db)).exec();
    return result.matchedCount === 1;
  }

  async rotateAfterHandoff(
    condition: RotationCondition, replacement: Rotation, context: ITransactionContext,
  ): Promise<IRegistrationDraftSession | null> {
    return this.rotate(condition, replacement, RegistrationDraftSessionScope.HANDOFF_VERIFICATION, replacement.scope, context);
  }

  rotateAfterContactVerification(
    condition: ContactRotationCondition, replacement: CredentialReplacement, context: ITransactionContext,
  ): Promise<IRegistrationDraftSession | null> {
    return this.rotate(
      condition, replacement, RegistrationDraftSessionScope.SELF_REGISTRATION,
      RegistrationDraftSessionScope.CONTACT_VERIFIED_REGISTRATION, context,
      { draftId: new Types.ObjectId(condition.draftId) },
    );
  }

  elevateMobile(session: IRegistrationDraftSession, replacementHash: string, now: Date, context: ITransactionContext): Promise<IRegistrationDraftSession | null> {
    return this.rotate({ id: session.id, currentCredentialHash: session.credentialHash, now },
      { credentialHash: replacementHash, expiresAt: session.expiresAt }, RegistrationDraftSessionScope.MOBILE_VERIFICATION,
      RegistrationDraftSessionScope.MOBILE_VERIFIED_REGISTRATION, context, { draftId: new Types.ObjectId(session.draftId) });
  }

  private async rotate(
    condition: RotationCondition, replacement: CredentialReplacement, currentScope: RegistrationDraftSessionScope,
    nextScope: RegistrationDraftSessionScope, context: ITransactionContext,
    filter: QueryFilter<IRegistrationDraftSessionModel> = {},
  ): Promise<IRegistrationDraftSession | null> {
    const session = requireMongoTransactionSession(context, RegistrationDraftSessionModel.db);
    if (replacement.expiresAt <= condition.now || replacement.credentialHash === condition.currentCredentialHash) {
      return null;
    }

    const document = await RegistrationDraftSessionModel.findOneAndUpdate({
      ...filter,
      _id: new Types.ObjectId(condition.id),
      credentialHash: condition.currentCredentialHash,
      scope: currentScope,
      revokedAt: null,
      expiresAt: { $gt: condition.now, $gte: replacement.expiresAt },
    }, {
      $set: {
        credentialHash: replacement.credentialHash,
        scope: nextScope,
        expiresAt: replacement.expiresAt,
        lastUsedAt: condition.now,
      },
    }, { returnDocument: "after", runValidators: true, session }).select("+credentialHash").exec();
    return document === null ? null : RegistrationDraftSessionMapper.toEntity(document);
  }

  async revoke(id: string, revokedAt: Date, context?: ITransactionContext): Promise<void> {
    await RegistrationDraftSessionModel.updateOne(
      { _id: new Types.ObjectId(id), revokedAt: null },
      { $set: { revokedAt } },
      { runValidators: true },
    ).session(getMongoSession(context, RegistrationDraftSessionModel.db)).exec();
  }

  async revokeAllByDraftId(draftId: string, revokedAt: Date, context: ITransactionContext): Promise<void> {
    await RegistrationDraftSessionModel.updateMany(
      { draftId: new Types.ObjectId(draftId), revokedAt: null },
      { $set: { revokedAt } },
      { runValidators: true },
    ).session(requireMongoTransactionSession(context, RegistrationDraftSessionModel.db)).exec();
  }

  private async find(
    filter: QueryFilter<IRegistrationDraftSessionModel>, context?: ITransactionContext,
  ): Promise<IRegistrationDraftSession | null> {
    const document = await RegistrationDraftSessionModel.findOne(filter)
      .select("+credentialHash").session(getMongoSession(context, RegistrationDraftSessionModel.db)).exec();
    return document === null ? null : RegistrationDraftSessionMapper.toEntity(document);
  }
}
