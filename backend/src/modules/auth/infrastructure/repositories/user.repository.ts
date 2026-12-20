import type { HydratedDocument, QueryFilter } from "mongoose";

import { getMongoSession, requireMongoTransactionSession } from "../../../../infrastructure/database/mongodb/mongo-transaction-context.js";
import { BaseRepository } from "../../../../infrastructure/database/repositories/base.repository.js";
import { AccountStatus, ErrorMessage, UserRole, VerificationStatus } from "../../../../shared/constants/enums/index.js";
import { ValidationError } from "../../../../shared/errors/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import { normalizeIndianMobile } from "../../../../shared/validators/indian-mobile.validator.js";
import type { IUser } from "../../domain/entities/user.entity.js";
import type { CreateUserData, IUserRepository, IMobileStudentUserRepository } from "../../domain/repositories/user.repository.interface.js";
import { isSecurityVersion } from "../../domain/services/security-version.js";
import { UserMapper } from "../mappers/user.mapper.js";
import { UserModel, type IUserModel } from "../models/user.model.js";

export class UserRepository
  extends BaseRepository<IUserModel, IUser, CreateUserData>
  implements IUserRepository, IMobileStudentUserRepository {
  constructor() {
    super(UserModel);
  }

  protected toEntity(document: HydratedDocument<IUserModel>): IUser {
    return UserMapper.toEntity(document);
  }

  protected toPersistence(data: CreateUserData): Partial<IUserModel> {
    if (typeof data.email !== "string" || data.email.trim().length === 0) {
      throw new ValidationError(ErrorMessage.EMAIL_REQUIRED);
    }

    return {
      email: data.email.trim().toLowerCase(),
      phone: data.phone,
      passwordHash: data.passwordHash,
      securityVersion: 1,
      role: data.role,
      accountStatus: data.accountStatus,
      verificationStatus: data.verificationStatus,
      isEmailVerified: data.isEmailVerified,
      isPhoneVerified: data.isPhoneVerified,
      lastLoginAt: data.lastLoginAt,
    };
  }

  override async create(data: CreateUserData, context?: ITransactionContext): Promise<IUser> {
    const document = new this.model(this.toPersistence(data));
    return this.toEntity(await document.save({ session: getMongoSession(context, this.model.db) }));
  }

  async createVerifiedMobileStudent(data: { phone: string; passwordHash: string }, context: ITransactionContext): Promise<IUser> {
    const session = requireMongoTransactionSession(context, this.model.db);
    if (normalizeIndianMobile(data.phone) !== data.phone || !data.passwordHash) throw new ValidationError();
    const document = new this.model({ email: null, phone: data.phone, passwordHash: data.passwordHash, securityVersion: 1,
      role: UserRole.STUDENT, accountStatus: AccountStatus.ACTIVE, verificationStatus: VerificationStatus.PENDING,
      isEmailVerified: false, isPhoneVerified: true, lastLoginAt: null });
    return this.toEntity(await document.save({ session }));
  }

  createVerifiedSelfRegisteredStudent(
    data: { email: string; phone: string; passwordHash: string },
    context: ITransactionContext,
  ): Promise<IUser> {
    if (getMongoSession(context, this.model.db) === null) {
      throw new ValidationError(ErrorMessage.INVALID_REQUEST);
    }

    return this.create({
      email: data.email,
      phone: data.phone,
      passwordHash: data.passwordHash,
      role: UserRole.STUDENT,
      accountStatus: AccountStatus.ACTIVE,
      verificationStatus: VerificationStatus.INCOMPLETE,
      isEmailVerified: true,
      isPhoneVerified: true,
      lastLoginAt: null,
    }, context);
  }

  override findById(id: string, context?: ITransactionContext): Promise<IUser | null> {
    return this.findUser({ _id: id }, context);
  }

  findByEmail(email: string, context?: ITransactionContext): Promise<IUser | null> {
    return this.findUser({ email: email.trim().toLowerCase() }, context);
  }

  findByVerifiedStudentPhone(phone: string, context?: ITransactionContext): Promise<IUser | null> {
    const canonicalPhone = normalizeIndianMobile(phone);
    if (canonicalPhone === null) return Promise.resolve(null);

    return this.findUser({ phone: canonicalPhone, role: UserRole.STUDENT, isPhoneVerified: true }, context);
  }

  async registrationContactsAvailable(email: string, phone: string, context: ITransactionContext): Promise<boolean> {
    return await this.model.exists({ $or: [
      { email },
      { phone, role: UserRole.STUDENT, isPhoneVerified: true },
    ] }).session(getMongoSession(context, this.model.db)).exec() === null;
  }

  updatePasswordHash(
    userId: string, currentPasswordHash: string, newPasswordHash: string,
    expectedSecurityVersion: number, context: ITransactionContext,
  ): Promise<boolean> {
    return this.updateSecurityState({
      _id: userId, passwordHash: currentPasswordHash, accountStatus: AccountStatus.ACTIVE,
    }, expectedSecurityVersion, { passwordHash: newPasswordHash }, context);
  }

  async updateLastLogin(
    userId: string, lastLoginAt: Date, expectedSecurityVersion: number, context: ITransactionContext,
  ): Promise<boolean> {
    const result = await this.model.updateOne({
      _id: userId, securityVersion: expectedSecurityVersion, accountStatus: AccountStatus.ACTIVE,
    }, { $set: { lastLoginAt } })
      .session(getMongoSession(context, this.model.db)).exec();
    return result.matchedCount === 1;
  }

  replaceVerifiedStudentPhone(
    userId: string, currentPhone: string, verifiedPhone: string,
    expectedSecurityVersion: number, context: ITransactionContext,
  ): Promise<boolean> {
    const canonicalPhone = normalizeIndianMobile(verifiedPhone);
    if (canonicalPhone === null || normalizeIndianMobile(currentPhone) !== currentPhone ||
      currentPhone === canonicalPhone) {
      throw new ValidationError(ErrorMessage.INVALID_REQUEST);
    }

    return this.updateSecurityState({
      _id: userId, role: UserRole.STUDENT, accountStatus: AccountStatus.ACTIVE,
      phone: currentPhone, isPhoneVerified: true,
    }, expectedSecurityVersion, { phone: canonicalPhone, isPhoneVerified: true }, context);
  }

  setStudentAccountStatus(
    userId: string, currentStatus: AccountStatus, newStatus: AccountStatus,
    expectedSecurityVersion: number, context: ITransactionContext,
  ): Promise<boolean> {
    if (currentStatus === newStatus) return Promise.resolve(false);

    return this.updateSecurityState({
      _id: userId, role: UserRole.STUDENT, accountStatus: currentStatus,
    }, expectedSecurityVersion, { accountStatus: newStatus }, context);
  }

  private async findUser(filter: QueryFilter<IUserModel>, context?: ITransactionContext): Promise<IUser | null> {
    const document = await this.model.findOne(filter).select("+passwordHash")
      .session(getMongoSession(context, this.model.db)).exec();
    return document !== null && isSecurityVersion(document.securityVersion) ? this.toEntity(document) : null;
  }

  private async updateSecurityState(
    filter: QueryFilter<IUserModel>, expectedSecurityVersion: number,
    changes: { passwordHash: string } | { phone: string; isPhoneVerified: true } | { accountStatus: AccountStatus },
    context: ITransactionContext,
  ): Promise<boolean> {
    const session = getMongoSession(context, this.model.db);
    if (!isSecurityVersion(expectedSecurityVersion) || expectedSecurityVersion >= Number.MAX_SAFE_INTEGER) {
      return false;
    }

    const result = await this.model.updateOne(
      { ...filter, securityVersion: expectedSecurityVersion },
      { $set: changes, $inc: { securityVersion: 1 } },
      { runValidators: true },
    ).session(session).exec();
    return result.matchedCount === 1;
  }
}
