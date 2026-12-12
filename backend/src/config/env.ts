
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

const totpKeyId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const totpKeys = z.string().transform((value, context) => {
  let keys: unknown;
  try { keys = JSON.parse(value); } catch { /* Report a configuration error without the input. */ }
  const parsed = z.record(totpKeyId, z.string().regex(/^(?!0{64}$)[a-fA-F0-9]{64}$/)).safeParse(keys);
  if (!parsed.success) {
    context.addIssue({ code: "custom", message: "Expected a JSON object mapping TOTP key IDs to 32-byte hex keys" });
    return z.NEVER;
  }
  return parsed.data;
});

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

  GOOGLE_CLIENT_ID: z.preprocess((value) => value === "" ? undefined : value, z.string().trim().min(1).optional()),
  GOOGLE_CLIENT_SECRET: z.preprocess((value) => value === "" ? undefined : value, z.string().trim().min(1).optional()),
  GOOGLE_REDIRECT_URI: z.preprocess((value) => value === "" ? undefined : value, z.url().optional()),

  TURNSTILE_SECRET_KEY: z.string().trim().min(1).optional(),
  EMAIL_OTP_HASH_KEY: z.string().regex(/^[a-fA-F0-9]{64}$/),
  TOTP_ACTIVE_KEY_ID: z.preprocess((input) => input === "" ? undefined : input, totpKeyId.optional()),
  TOTP_ENCRYPTION_KEYS: z.preprocess((input) => input === "" ? undefined : input, totpKeys.optional()),

  SMS_PROVIDER: z.string().optional(),
  SMS_API_URL: z.string().optional(),
  SMS_API_TOKEN: z.string().optional(),
  SMS_SENDER_ID: z.string().optional(),
  SMS_ENTITY_ID: z.string().optional(),
  SMS_DLT_TEMPLATE_ID: z.string().optional(),
  SMS_DLT_TEMPLATE: z.string().optional(),
  SMS_OTP_HASH_KEY: z.string().optional(),
  SMS_LIVE_ENABLED: z.string().optional(),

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
}).superRefine((config, context) => {
  if (config.GOOGLE_CLIENT_ID || config.GOOGLE_CLIENT_SECRET || config.GOOGLE_REDIRECT_URI) {
    const redirect = config.GOOGLE_REDIRECT_URI ? new URL(config.GOOGLE_REDIRECT_URI) : undefined;
    const local = config.NODE_ENV !== "production" && redirect?.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(redirect.hostname);
    if (!config.GOOGLE_CLIENT_ID || !config.GOOGLE_CLIENT_SECRET || !redirect ||
        (!local && redirect.protocol !== "https:") || redirect.username || redirect.password ||
        redirect.search || redirect.hash || redirect.pathname !== `${config.API_PREFIX.replace(/\/+$/, "")}/auth/google/callback`) {
      context.addIssue({ code: "custom", path: ["GOOGLE_REDIRECT_URI"], message: "Configure all Google credentials and an HTTPS Google callback URL (HTTP is permitted on local development hosts)" });
    }
  }
  const active = config.TOTP_ACTIVE_KEY_ID;
  const keys = config.TOTP_ENCRYPTION_KEYS;
  if (!active && !keys) return;
  if (!active || !keys || !Object.hasOwn(keys, active)) {
    context.addIssue({ code: "custom", path: ["TOTP_ACTIVE_KEY_ID"], message: "Set an active ID present in TOTP_ENCRYPTION_KEYS" });
  }
  const values = Object.values(keys ?? {}).map((key) => key.toLowerCase());
  if (values.includes(config.EMAIL_OTP_HASH_KEY.toLowerCase()) || new Set(values).size !== values.length) {
    context.addIssue({ code: "custom", path: ["TOTP_ENCRYPTION_KEYS"], message: "Use distinct TOTP keys separate from the email verification key" });
  }
  if (config.NODE_ENV === "production" && !config.FRONTEND_URL.startsWith("https://")) {
    context.addIssue({ code: "custom", path: ["FRONTEND_URL"], message: "TOTP enrollment requires an HTTPS frontend" });
  }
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
