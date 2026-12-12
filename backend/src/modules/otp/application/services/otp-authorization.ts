import { z } from "zod";

import { OtpChannel, OtpPurpose, OtpSubjectType } from "../../../../shared/constants/enums/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import { normalizeIndianMobile } from "../../../../shared/validators/indian-mobile.validator.js";
import type { IOtpChallenge } from "../../domain/entities/otp-challenge.entity.js";
import type { IOtpOperationIdentity, IOtpSecurityService } from "../../domain/services/otp-security.service.interface.js";
import { invalidOtp } from "./otp-errors.js";

export interface IAuthorizedOtpContext extends IOtpOperationIdentity {
  // Server-derived operation identity, including the relevant contact revision for a draft.
  operation: readonly [string, ...string[]];
  clientIp: string;
}

// The calling application supplies this resolver after enforcing route, account and record authorization.
// It must re-read or guard concurrent authorization changes within the supplied transaction.
export type ResolveOtpAuthorization = (
  context: ITransactionContext, resendChannel?: OtpChannel,
) => Promise<IAuthorizedOtpContext | null>;

export type BoundOtpOperation = IOtpOperationIdentity & { bindingDigest: string; clientIp: string };

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());
const objectIdPattern = /^[a-f0-9]{24}$/;

export function isOtpId(value: string): boolean {
  return value.length === 24 && objectIdPattern.test(value);
}

function supported(identity: IOtpOperationIdentity): boolean {
  switch (identity.purpose) {
    case OtpPurpose.STUDENT_ACCOUNT_ACTIVATION:
      return identity.subjectType === OtpSubjectType.REGISTRATION_DRAFT &&
        (identity.channel === OtpChannel.EMAIL || identity.channel === OtpChannel.SMS);
    case OtpPurpose.STAFF_ASSISTED_ACTIVATION:
      return identity.subjectType === OtpSubjectType.REGISTRATION_DRAFT && identity.channel === OtpChannel.SMS;
    case OtpPurpose.PHONE_VERIFICATION:
      return identity.subjectType === OtpSubjectType.USER && identity.channel === OtpChannel.SMS;
    case OtpPurpose.PHONE_CHANGE:
      return identity.subjectType === OtpSubjectType.PROFILE_CHANGE_REQUEST && identity.channel === OtpChannel.SMS;
    default:
      return false;
  }
}

export async function resolveOtpOperation(
  authorization: ResolveOtpAuthorization, security: IOtpSecurityService, context: ITransactionContext,
): Promise<BoundOtpOperation> {
  const authorized = await authorization(context);
  if (!authorized || !supported(authorized) || !isOtpId(authorized.subjectId) ||
    !authorized.clientIp.trim() || !authorized.operation.length || authorized.operation.some((part) => !part.length)) {
    throw invalidOtp();
  }

  const destination = authorized.channel === OtpChannel.EMAIL
    ? emailSchema.safeParse(authorized.destination).data
    : normalizeIndianMobile(authorized.destination);
  if (!destination) throw invalidOtp();

  const identity = {
    purpose: authorized.purpose, channel: authorized.channel, destination,
    subjectType: authorized.subjectType, subjectId: authorized.subjectId,
  };
  return {
    ...identity,
    bindingDigest: security.hashOperationBinding(identity, authorized.operation),
    clientIp: authorized.clientIp,
  };
}

export function matchesOtpOperation(challenge: IOtpChallenge, operation: BoundOtpOperation): boolean {
  return challenge.purpose === operation.purpose && challenge.channel === operation.channel &&
    challenge.destination === operation.destination && challenge.subjectType === operation.subjectType &&
    challenge.subjectId === operation.subjectId && challenge.bindingDigest === operation.bindingDigest;
}
