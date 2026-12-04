
import { once } from "node:events";
import { createServer, type Server } from "node:http";

import app from "./app.js";

import { env } from "./config/env.js";
import { logger } from "./config/logger.js";

import {
  connectDatabase,
  disconnectDatabase,
} from "./database/prisma.js";
import { connectRedis, disconnectRedis } from "./database/redis.js";

const HTTP_DRAIN_TIMEOUT_MS = 8000;
const SHUTDOWN_TIMEOUT_MS = 10000;

let server: Server | undefined;

let isShuttingDown = false;

async function startServer(): Promise<void> {
  try {
    await connectDatabase();
    if (isShuttingDown) return;

    await connectRedis();
    if (isShuttingDown) return;

    server = createServer(app);
    server.listen(env.PORT, env.HOST);
    await once(server, "listening");
    if (isShuttingDown) return;

    server.on("error", (error) => {
      logger.fatal(
        { err: error },
        "Server error"
      );

      void shutdown("SERVER_ERROR", 1);
    });

    logger.info(
      {
        application: env.APP_NAME,
        version: env.APP_VERSION,
        environment: env.NODE_ENV,
        server: `http://${env.HOST}:${env.PORT}`,
        api: `http://${env.HOST}:${env.PORT}${env.API_PREFIX}`,
      },
      "Organization server started successfully"
    );
  } catch (error) {
    logger.fatal(
      { err: error },
      "Application startup failed"
    );

    await shutdown("STARTUP_ERROR", 1);
  }
}

async function shutdown(
  signal: string,
  exitCode = 0
): Promise<void> {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;

  logger.info(
    { signal },
    "Graceful shutdown initiated"
  );

  const timeout = setTimeout(() => {
    logger.error("Graceful shutdown timed out");

    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);

  timeout.unref();

  try {
    if (server) {
      const activeServer = server;
      let drainTimeout: NodeJS.Timeout | undefined;

      try {
        await new Promise<void>((resolve, reject) => {
          drainTimeout = setTimeout(() => {
            activeServer.closeAllConnections();
            reject(new Error("HTTP request drain timed out"));
          }, HTTP_DRAIN_TIMEOUT_MS);

          activeServer.close((error) => {
            if (error && (error as NodeJS.ErrnoException).code !== "ERR_SERVER_NOT_RUNNING") {
              reject(error);
              return;
            }

            resolve();
          });
        });
      } finally {
        clearTimeout(drainTimeout);
      }
    }
  } catch (error) {
    logger.error(
      { err: error },
      "HTTP server shutdown failed"
    );

    exitCode = 1;
  }

  try {
    disconnectRedis();
  } catch {
    logger.error({ service: "redis" }, "Redis disconnection failed");
    exitCode = 1;
  }

  try {
    await disconnectDatabase();
  } catch (error) {
    logger.error(
      { err: error },
      "Database disconnection failed"
    );

    exitCode = 1;
  } finally {
    clearTimeout(timeout);
  }

  process.exit(exitCode);
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

void startServer();
