
import rateLimit from "express-rate-limit";

import { HTTP_STATUS } from "../constants/http-status.js";
import { sendError } from "../utils/api-response.js";

export const apiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,

  limit: 300,

  standardHeaders: "draft-8",
  legacyHeaders: false,

  handler: (_req, res) => {
    sendError(
      res,
      "Too many requests. Please try again later.",
      HTTP_STATUS.TOO_MANY_REQUESTS
    );
  },
});
