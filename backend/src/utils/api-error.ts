
import { HTTP_STATUS } from "../constants/http-status.js";

export type ApiErrorFeedback = { code: string; retryAfterSeconds?: number };

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly errors?: unknown;

  constructor(
    message: string,
    statusCode: number = HTTP_STATUS.INTERNAL_SERVER_ERROR,
    errors?: unknown,
    public readonly feedback?: ApiErrorFeedback
  ) {
    super(message);

    this.name = "ApiError";
    this.statusCode = statusCode;
    this.errors = errors;

    Error.captureStackTrace(this, this.constructor);
  }
}
