
import rateLimit from "express-rate-limit";

import { HTTP_STATUS } from "../constants/http-status.js";
import { logger } from "../config/logger.js";
import { sendError } from "../utils/api-response.js";

export const apiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 300,

  standardHeaders: "draft-8",
  legacyHeaders: false,

  handler: (_req, res) => {
    logger.warn({ event: "api_rate_limited", requestId: res.getHeader("X-Request-ID") }, "API rate limit reached");
    sendError(
      res,
      "Too many requests. Please try again later.",
      HTTP_STATUS.TOO_MANY_REQUESTS,
      undefined,
      { code: "API_RATE_LIMIT" }
    );
  },
});
