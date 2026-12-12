import { ErrorCode, ErrorMessage, HttpStatusCode } from "../../../../shared/constants/enums/index.js";
import { AppError } from "../../../../shared/errors/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { ITransactionManager } from "../../../../shared/interfaces/transaction-manager.interface.js";

export const invalidOtp = () => new AppError(ErrorMessage.INVALID_OTP, HttpStatusCode.BAD_REQUEST, ErrorCode.OTP_INVALID);
export const expiredOtp = () => new AppError(ErrorMessage.OTP_EXPIRED, HttpStatusCode.GONE, ErrorCode.OTP_EXPIRED);
export const otpConflict = () => new AppError(ErrorMessage.OTP_CONFLICT, HttpStatusCode.CONFLICT, ErrorCode.OTP_CONFLICT);
export const otpRateLimited = (verification: boolean) => new AppError(
  verification ? ErrorMessage.TOO_MANY_OTP_ATTEMPTS : ErrorMessage.TOO_MANY_OTP_REQUESTS,
  HttpStatusCode.TOO_MANY_REQUESTS, ErrorCode.RATE_LIMIT_EXCEEDED,
);

export async function runOtpTransaction<T>(
  transactions: ITransactionManager, operation: (context: ITransactionContext) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await transactions.execute(operation);
    } catch (error) {
      if (!(typeof error === "object" && error !== null && "code" in error && error.code === 11000)) {
        throw error;
      }
      // A concurrent bucket or challenge insert aborted the transaction. Re-read in a new one.
      if (attempt > 0) throw otpConflict();
    }
  }
}
