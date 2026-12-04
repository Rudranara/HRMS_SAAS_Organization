
import type { Request, Response } from "express";

import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";

import { HTTP_STATUS } from "../../constants/http-status.js";

import {
  sendSuccess,
  sendError,
} from "../../utils/api-response.js";

import {
  checkDatabaseConnection,
} from "../../database/prisma.js";
import { checkRedisConnection } from "../../database/redis.js";

export function getHealth(
  _req: Request,
  res: Response
): Response {
  return sendSuccess(
    res,
    "Organization API is running",
    {
      application: env.APP_NAME,
      version: env.APP_VERSION,
      status: "UP",
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
      uptime: Math.floor(process.uptime()),
    }
  );
}

export async function getReadiness(
  _req: Request,
  res: Response
): Promise<Response> {
  const [database, redis] = await Promise.allSettled([
    checkDatabaseConnection(),
    checkRedisConnection(),
  ]);
  const services = {
    database: database.status === "fulfilled" ? "UP" : "DOWN",
    redis: redis.status === "fulfilled" ? "UP" : "DOWN",
  };

  if (services.database === "DOWN" || services.redis === "DOWN") {
    logger.debug({ services }, "Readiness check failed");
    return sendError(
      res,
      "Organization API is not ready",
      HTTP_STATUS.SERVICE_UNAVAILABLE,
      services
    );
  }

  return sendSuccess(res, "Organization API is ready", {
    status: "READY",
    services,
    timestamp: new Date().toISOString(),
  });
}
