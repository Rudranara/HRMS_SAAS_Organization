import { createHmac } from "node:crypto";
import { z } from "zod";
import { env } from "../../config/env.js";
import { redisKey, sendBoundedRedisCommand } from "../../database/redis.js";
import { ApiError } from "../../utils/api-error.js";

const digestKey = Buffer.from(env.EMAIL_OTP_HASH_KEY, "hex");
const digestSchema = z.string().regex(/^[a-f0-9]{64}$/);
const challengeSchema = z.strictObject({
  id: z.uuid(),
  accountBinding: digestSchema,
  onboardingBinding: digestSchema,
  grantBinding: digestSchema,
  envelope: z.base64(),
  keyId: z.string().min(1).max(64),
  expiresAt: z.int().positive(),
  attempts: z.int().min(0).max(5),
  claimedUntil: z.int().nonnegative(),
});

export type TotpChallenge = z.infer<typeof challengeSchema>;
export type StoredChallenge = { raw: string; value: TotpChallenge };

export function totpBinding(purpose: "account" | "grant" | "recovery-notice", value: string) {
  return createHmac("sha256", digestKey).update(`hrms:totp:${purpose}:v1\0`).update(value).digest("hex");
}

export function totpUnavailable() {
  return new ApiError("Authenticator setup is temporarily unavailable. Please try again.", 503, undefined, {
    code: "TOTP_UNAVAILABLE", retryAfterSeconds: 5,
  });
}

function challengeKey(accountBinding: string) {
  return redisKey("totp-enrollment", accountBinding);
}

async function command<T>(args: string[]) {
  try { return await sendBoundedRedisCommand<T>(args, 1000); }
  catch { throw totpUnavailable(); }
}

export async function readChallenge(accountBinding: string): Promise<StoredChallenge | null> {
  const raw = await command<string | null>(["GET", challengeKey(accountBinding)]);
  if (raw === null) return null;
  try {
    return { raw, value: challengeSchema.parse(JSON.parse(raw)) };
  } catch {
    throw totpUnavailable();
  }
}

// Compare the entire snapshot so a late command cannot overwrite a replacement or refund another attempt.
const transition = `
local current = redis.call('GET', KEYS[1]) or ''
if current ~= ARGV[1] then return 0 end
if ARGV[2] == '' then
  redis.call('DEL', KEYS[1])
else
  redis.call('SET', KEYS[1], ARGV[2], 'PXAT', ARGV[3])
end
return 1
`;

export async function changeChallenge(accountBinding: string, previous: StoredChallenge | null, next: TotpChallenge | null) {
  const raw = next ? JSON.stringify(next) : "";
  const changed = await command<number>([
    "EVAL", transition, "1", challengeKey(accountBinding), previous?.raw ?? "", raw, String(next?.expiresAt ?? 0),
  ]);
  if (changed !== 1) throw new ApiError("Authenticator setup changed. Check its status and try again.", 409, undefined, {
    code: "TOTP_ENROLLMENT_IN_PROGRESS",
  });
  return next ? { raw, value: next } : null;
}
