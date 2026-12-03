
import type { Response } from "express";
import { HTTP_STATUS } from "../constants/http-status.js";
import type { ApiErrorFeedback } from "./api-error.js";

export function sendSuccess<T>(
  res: Response,
  message: string,
  data: T,
  statusCode: number = HTTP_STATUS.OK
): Response {
  return res.status(statusCode).json({
    success: true,
    message,
    data,
  });
}

export function sendError(
  res: Response,
  message: string,
  statusCode: number = HTTP_STATUS.INTERNAL_SERVER_ERROR,
  errors?: unknown,
  feedback?: ApiErrorFeedback
): Response {
  return res.status(statusCode).json({
    success: false,
    message,
    ...feedback,
    ...(errors !== undefined && { errors }),
  });
}
