
import pino from "pino";
import { env } from "./env.js";

export const logger = pino({
  name: env.APP_NAME,
  level: env.LOG_LEVEL,

  timestamp: pino.stdTimeFunctions.isoTime,

  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      'res.headers["set-cookie"]',
      "password",
      "passwordHash",
      "accessToken",
      "refreshToken",
      "manualKey",
      "qrDataUrl",
      "secretEnvelope",
      "req.body.password",
      "req.body.code",
      "req.body.refreshToken",
      "res.body.data.accessToken",
      "res.body.data.refreshToken",
      "res.body.data.manualKey",
      "res.body.data.qrDataUrl",
    ],
    censor: "[REDACTED]",
  },
});
