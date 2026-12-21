import { Types } from "mongoose";
import { getMongoSession, requireMongoTransactionSession } from "../../../../infrastructure/database/mongodb/mongo-transaction-context.js";
import { AccountStatus, UserRole, VerificationStatus } from "../../../../shared/constants/enums/index.js";
import { ConflictError, ForbiddenError } from "../../../../shared/errors/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { AdmissionActor, AdmissionIdentity, IAdmissionIdentityRepository } from "../../domain/repositories/admission-identity.repository.interface.js";
import { UserModel } from "../models/user.model.js";
import { SessionModel } from "../models/session.model.js";

export class AdmissionIdentityRepository implements IAdmissionIdentityRepository {
  async find(id: string, context?: ITransactionContext): Promise<AdmissionIdentity | null> {
    const user = await UserModel.findById(id).select("role accountStatus verificationStatus securityVersion").session(getMongoSession(context, UserModel.db)).lean().exec();
    return user && { id: user._id.toHexString(), role: user.role, accountStatus: user.accountStatus,
      verificationStatus: user.verificationStatus, securityVersion: user.securityVersion };
  }
  async authorize(actor: AdmissionActor, roles: readonly UserRole[], context: ITransactionContext) {
    const session = requireMongoTransactionSession(context, UserModel.db);
    const user = await UserModel.updateOne({ _id: actor.userId, role: { $in: roles }, accountStatus: AccountStatus.ACTIVE,
      verificationStatus: VerificationStatus.APPROVED, securityVersion: actor.securityVersion },
      { $inc: { admissionAuthorizationFence: 1 } }, { session, timestamps: false }).exec();
    if (user.matchedCount !== 1) throw new ForbiddenError();
    const authenticated = await SessionModel.updateOne({ _id: actor.sessionId, userId: new Types.ObjectId(actor.userId),
      securityVersion: actor.securityVersion, revokedAt: null, expiresAt: { $gt: new Date() } },
      { $inc: { admissionAuthorizationFence: 1 } }, { session, timestamps: false }).exec();
    if (authenticated.matchedCount !== 1) throw new ForbiddenError();
  }
  async fenceStudent(user: AdmissionIdentity, context: ITransactionContext) {
    const result = await UserModel.updateOne({ _id: user.id, role: UserRole.STUDENT, accountStatus: user.accountStatus,
      verificationStatus: user.verificationStatus, securityVersion: user.securityVersion }, { $inc: { admissionAuthorizationFence: 1 } },
      { session: requireMongoTransactionSession(context, UserModel.db), timestamps: false }).exec();
    if (result.matchedCount !== 1) throw new ConflictError();
  }
  async transition(user: AdmissionIdentity, next: VerificationStatus, context: ITransactionContext) {
    const result = await UserModel.updateOne({ _id: user.id, role: UserRole.STUDENT, accountStatus: AccountStatus.ACTIVE,
      verificationStatus: user.verificationStatus, securityVersion: user.securityVersion },
      { $set: { verificationStatus: next }, $inc: { admissionAuthorizationFence: 1 } },
      { session: requireMongoTransactionSession(context, UserModel.db), runValidators: true }).exec();
    if (result.matchedCount !== 1) throw new ConflictError();
  }
}
