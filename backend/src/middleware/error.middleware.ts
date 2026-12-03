
import type {
  Request,
  Response,
  NextFunction,
} from "express";

import { ZodError } from "zod";

import { HTTP_STATUS } from "../constants/http-status.js";
import { ApiError } from "../utils/api-error.js";
import { sendError } from "../utils/api-response.js";
import { logger } from "../config/logger.js";
import { safeRequestPath } from "../utils/request-log.js";

export function errorMiddleware(
  error: unknown,
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error instanceof ApiError) {
    if (error.feedback) {
      const { code, retryAfterSeconds } = error.feedback;
      if (retryAfterSeconds !== undefined) res.setHeader("Retry-After", retryAfterSeconds);
      logger.warn({ requestId: res.getHeader("X-Request-ID"), code, statusCode: error.statusCode, retryAfterSeconds }, "API request rejected");
    }
    sendError(
      res,
      error.message,
      error.statusCode,
      error.errors,
      error.feedback
    );

    return;
  }

  if (error instanceof ZodError) {
    sendError(
      res,
      "Validation failed",
      HTTP_STATUS.UNPROCESSABLE_ENTITY,
      error.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      }))
    );

    return;
  }

  if (error instanceof SyntaxError && "status" in error) {
    if (error.status === 400) {
      sendError(
        res,
        "Invalid JSON request body",
        HTTP_STATUS.BAD_REQUEST
      );

      return;
    }
  }

  if (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    error.status === 413
  ) {
    sendError(res, "Request body too large", 413);
    return;
  }

  logger.error(
    {
      errorType: error instanceof Error ? error.name : "unknown",
      requestId: res.getHeader("X-Request-ID"),
      method: req.method,
      path: safeRequestPath(req.originalUrl),
    },
    "Unhandled API error"
  );

  sendError(
    res,
    "Internal server error",
    HTTP_STATUS.INTERNAL_SERVER_ERROR
  );
}
