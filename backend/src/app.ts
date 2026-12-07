
import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import cookieParser from "cookie-parser";
import { pinoHttp } from "pino-http";

import { randomUUID } from "node:crypto";

import { env } from "./config/env.js";
import { logger } from "./config/logger.js";

import { apiRateLimiter } from "./middleware/rate-limit.middleware.js";
import { notFoundMiddleware } from "./middleware/not-found.middleware.js";
import { errorMiddleware } from "./middleware/error.middleware.js";
import { safeRequestPath } from "./utils/request-log.js";

import apiRoutes from "./routes/index.js";
import healthRoutes from "./modules/health/health.routes.js";

const app = express();

app.disable("x-powered-by");
app.set("trust proxy", false);

// Request logging
app.use(
  pinoHttp({
    logger,
    serializers: {
      req: (request) => ({
        id: request.id,
        method: request.method,
        url: safeRequestPath(request.url ?? ""),
      }),
    },

    genReqId: (_req, res) => {
      const requestId = randomUUID();

      res.setHeader("X-Request-ID", requestId);

      return requestId;
    },
  })
);

// Security headers
app.use(helmet());

// Apply to malformed requests and rate-limit responses as well as successful enrollment responses.
app.use(`${env.API_PREFIX.replace(/\/+$/, "")}/onboarding/totp`, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store, no-transform");
  next();
});

// Cross-origin access
app.use(
  cors({
    origin: env.FRONTEND_URL,
    credentials: true,

    methods: [
      "GET",
      "POST",
      "PUT",
      "PATCH",
      "DELETE",
      "OPTIONS",
    ],

    allowedHeaders: [
      "Content-Type",
      "Authorization",
    ],

    exposedHeaders: ["X-Request-ID", "Retry-After", "RateLimit", "RateLimit-Policy", "X-Email-Delivery"],
  })
);

// Response compression
app.use(compression());

// Infrastructure probes do not consume the business API rate limit.
app.use(`${env.API_PREFIX.replace(/\/$/, "")}/health`, healthRoutes);

// API rate limiting
app.use(env.API_PREFIX, apiRateLimiter);

// Request body parsing
app.use(express.json({ limit: "1mb" }));

app.use(
  express.urlencoded({
    extended: true,
    limit: "1mb",
  })
);

// Cookie parsing
app.use(cookieParser());

// API routes
app.use(env.API_PREFIX, apiRoutes);

// Not-found handler
app.use(notFoundMiddleware);

// Global error handler
app.use(errorMiddleware);

export default app;
