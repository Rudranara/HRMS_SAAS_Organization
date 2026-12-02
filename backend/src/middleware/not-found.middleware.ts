
import type {
  Request,
  Response,
  NextFunction,
} from "express";

import { ApiError } from "../utils/api-error.js";
import { HTTP_STATUS } from "../constants/http-status.js";

export function notFoundMiddleware(
  _req: Request,
  _res: Response,
  next: NextFunction
): void {
  next(
    new ApiError(
      "API endpoint not found",
      HTTP_STATUS.NOT_FOUND
    )
  );
}
