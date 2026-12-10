import type {
  HttpStatusCode,
  ErrorCode,
} from "../constants/enums/index.js";

import type {
  IValidationError,
} from "../interfaces/validation-error.interface.js";

export interface ISuccessResponse<T = unknown> {
  success: true;
  statusCode: HttpStatusCode;
  message: string;
  data?: T;
}

export interface IErrorResponse {
  success: false;
  statusCode: HttpStatusCode;
  message: string;
  errorCode: ErrorCode;
  errors?: IValidationError[];
}

export type ApiResponse<T = unknown> =
  | ISuccessResponse<T>
  | IErrorResponse;