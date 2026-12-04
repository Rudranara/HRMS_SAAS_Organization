
import "dotenv/config";
import { isIP } from "node:net";
import { z } from "zod";

function isRedisUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const database = url.pathname.slice(1);
    decodeURIComponent(url.username);
    decodeURIComponent(url.password);

    return (
      /^rediss?:\/\//.test(value) &&
      !/[\s?#\\]/.test(value) &&
      (isIP(host) > 0 || /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*\.?$/i.test(host)) &&
      url.port !== "0" &&
      (database === "" || (/^\d+$/.test(database) && Number.isSafeInteger(Number(database))))
    );
  } catch {
    return false;
  }
}

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  APP_NAME: z.string().min(1),

  APP_VERSION: z.string().default("1.0.0"),

  HOST: z.string().default("127.0.0.1"),

  PORT: z.coerce.number().int().min(1).max(65535),

  API_PREFIX: z.string().startsWith("/").default("/api/v1"),

  FRONTEND_URL: z.string().url(),

  TURNSTILE_SECRET_KEY: z.string().trim().min(1).optional(),
  EMAIL_OTP_HASH_KEY: z.string().regex(/^[a-fA-F0-9]{64}$/),

  DATABASE_URL: z.string().startsWith("mysql://"),

  REDIS_URL: z.string().refine(
    isRedisUrl,
    "Expected a redis:// or rediss:// URL with a host and an optional numeric database"
  ),
  REDIS_KEY_PREFIX: z.string().max(128).regex(/^(?:[a-zA-Z0-9_-]+:)+$/),
  REDIS_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(1).max(30000),

  SMTP_HOST: z.string().trim().pipe(z.hostname()),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535),
  SMTP_SECURE: z.enum(["true", "false"]).transform((value) => value === "true"),
  SMTP_USER: z.string().trim().min(1),
  SMTP_PASSWORD: z.string().min(1),
  MAIL_FROM_NAME: z.string().trim().min(1),
  MAIL_FROM_EMAIL: z.string().trim().pipe(z.email()),
  MAIL_COMPANY_ADDRESS: z.string().trim().min(1).optional(),
  MAIL_HELP_URL: z.url({ protocol: /^https?$/ }).optional(),
  MAIL_PRIVACY_URL: z.url({ protocol: /^https?$/ }).optional(),
  MAIL_TERMS_URL: z.url({ protocol: /^https?$/ }).optional(),

  LOG_LEVEL: z
    .enum([
      "fatal",
      "error",
      "warn",
      "info",
      "debug",
      "trace",
      "silent",
    ])
    .default("info"),
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
  console.error(
    "Invalid environment configuration:",
    result.error.flatten().fieldErrors
  );

  process.exit(1);
}

export const env = result.data;

export type Environment = typeof env;
