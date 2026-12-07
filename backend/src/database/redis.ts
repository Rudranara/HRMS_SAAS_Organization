import { isIP } from "node:net";
import { createClient } from "redis";

import { env } from "../config/env.js";
import { logger } from "../config/logger.js";

const INITIAL_ATTEMPTS = 3;
const INITIAL_RETRY_BUDGET_MS = 500;
const PING_TIMEOUT_MS = 1000;
const redisUrl = new URL(env.REDIS_URL);
const hostname = redisUrl.hostname.replace(/^\[|\]$/g, "");

let hasConnected = false;
let connecting: Promise<void> | undefined;

export const redis = createClient({
  url: env.REDIS_URL,
  disableOfflineQueue: true,
  commandsQueueMaxLength: 256,
  pingInterval: 10000,
  socket: {
    ...(redisUrl.protocol === "rediss:" && {
      tls: true,
      rejectUnauthorized: true,
      servername: isIP(hostname) ? undefined : hostname,
    }),
    connectTimeout: env.REDIS_CONNECT_TIMEOUT_MS,
    socketTimeout: 30000,
    reconnectStrategy: (retries) => {
      if (!hasConnected && retries >= INITIAL_ATTEMPTS - 1) {
        return false;
      }

      const backoff = Math.min(100 * 2 ** retries, 3000);
      return backoff + Math.floor(Math.random() * 100);
    },
  },
});

redis.on("error", () => logger.warn({ service: "redis" }, "Redis connection error"));
redis.on("reconnecting", () => logger.debug({ service: "redis" }, "Redis reconnecting"));
redis.on("ready", () => logger.info({ service: "redis" }, "Redis connection ready"));
redis.on("end", () => logger.info({ service: "redis" }, "Redis connection closed"));

async function withDeadline<T>(operation: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timeout: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

export function sendBoundedRedisCommand<T>(args: readonly string[], timeoutMs: number): Promise<T> {
  return withDeadline(
    redis.sendCommand<T>(args, { timeout: timeoutMs }),
    timeoutMs,
    "Redis command timed out"
  );
}

export async function checkRedisConnection(): Promise<void> {
  if (!redis.isReady) {
    throw new Error("Redis connection is not ready");
  }

  const reply = await withDeadline(
    redis.withCommandOptions({ timeout: PING_TIMEOUT_MS }).ping(),
    PING_TIMEOUT_MS,
    "Redis PING timed out"
  );

  if (reply !== "PONG") {
    throw new Error("Unexpected Redis PING response");
  }
}

export function connectRedis(): Promise<void> {
  if (connecting) {
    return connecting;
  }

  if (redis.isOpen) {
    return checkRedisConnection();
  }

  hasConnected = false;
  connecting = withDeadline(
    redis.connect(),
    INITIAL_ATTEMPTS * env.REDIS_CONNECT_TIMEOUT_MS + INITIAL_RETRY_BUDGET_MS,
    "Redis connection timed out"
  )
    .then(checkRedisConnection)
    .then(() => {
      hasConnected = true;
    })
    .catch(() => {
      disconnectRedis();
      throw new Error("Redis startup check failed. Verify the Redis service and configuration.");
    })
    .finally(() => {
      connecting = undefined;
    });

  return connecting;
}

export function disconnectRedis(): void {
  if (redis.isOpen) {
    // HTTP requests have drained. Reject any remaining commands and stop retries.
    redis.destroy();
  }
}

type RedisNamespace = "cache" | "session" | "rate-limit" | "lock" | "totp-enrollment" | "test";

export function redisKey(namespace: RedisNamespace, id: string): string {
  return `${env.REDIS_KEY_PREFIX}${namespace}:${id}`;
}
