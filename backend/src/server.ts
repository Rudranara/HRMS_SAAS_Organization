
import type { Server } from "node:http";

import app from "./app.js";

import { env } from "./config/env.js";
import { logger } from "./config/logger.js";

import {
  connectDatabase,
  disconnectDatabase,
} from "./database/prisma.js";

let server: Server | undefined;

let isShuttingDown = false;

async function startServer(): Promise<void> {
  try {
    await connectDatabase();

    server = app.listen(env.PORT, env.HOST, () => {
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
    });

    server.on("error", (error) => {
      logger.fatal(
        { err: error },
        "Server error"
      );

      void shutdown("SERVER_ERROR", 1);
    });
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
  }, 10000);

  timeout.unref();

  try {
    if (server?.listening) {
      const activeServer = server;

      await new Promise<void>((resolve, reject) => {
        activeServer.close((error) => {
          if (error) {
            reject(error);
            return;
          }

          resolve();
        });
      });
    }
  } catch (error) {
    logger.error(
      { err: error },
      "HTTP server shutdown failed"
    );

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
