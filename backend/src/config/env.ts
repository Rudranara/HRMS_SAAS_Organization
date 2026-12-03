
import "dotenv/config";
import { z } from "zod";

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
