import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/api-error.js";
import { sendSuccess } from "../../utils/api-response.js";
import { rotateProfileTokenSession } from "./profile-refresh-token.js";
import { profileRefreshCookie, setProfileTokenCookies } from "./profile-token-cookies.js";

const router = Router();
const request = z.strictObject({ refreshToken: z.string().min(1).max(2048).optional() });

router.post("/", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!req.is("application/json")) throw new ApiError("Submit the refresh token as JSON.", 415);
  const { refreshToken } = request.parse(req.body);
  if (refreshToken !== undefined) {
    const { tokens } = await rotateProfileTokenSession(refreshToken);
    sendSuccess(res, "Session refreshed.", tokens);
    return;
  }

  if (req.get("Origin") !== new URL(env.FRONTEND_URL).origin) {
    throw new ApiError("This request origin is not allowed.", 403);
  }
  const { tokens, sessionExpiresAt } = await rotateProfileTokenSession(req.cookies[profileRefreshCookie]);
  setProfileTokenCookies(res, tokens, sessionExpiresAt);
  sendSuccess(res, "Session refreshed.", null);
});

export default router;
