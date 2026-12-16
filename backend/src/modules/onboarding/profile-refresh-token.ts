import { hkdfSync, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { redisKey, sendBoundedRedisCommand } from "../../database/redis.js";
import { ApiError } from "../../utils/api-error.js";
import { issueProfileAccessToken } from "./profile-access-token.js";

const algorithm = "HS256";
const issuer = "hrms";
const audience = "hrms:profile-refresh";
const tokenType = "hrms-profile-refresh+jwt";
const renewableSessionLifetimeMs = 400 * 24 * 60 * 60_000;
const signingKey = Buffer.from(hkdfSync("sha256", Buffer.from(env.EMAIL_OTP_HASH_KEY, "hex"), "",
  "hrms:profile-refresh-token:v1", 32));
const claims = z.object({ sub: z.string().regex(/^[a-f0-9]{64}$/), jti: z.uuid(), exp: z.int() });

// A replay of a previously issued token revokes the refresh session.
const rotate = `
local current = redis.call('GET', KEYS[1])
if not current or current == 'revoked' then return 0 end
if current ~= ARGV[1] then
  redis.call('SET', KEYS[1], 'revoked', 'KEEPTTL')
  return 0
end
redis.call('SET', KEYS[1], ARGV[2], 'EXAT', ARGV[3])
return 1`;

function invalidRefresh() {
  return new ApiError("Your refresh session is invalid or expired. Sign in again.", 401, undefined,
    { code: "PROFILE_REFRESH_SESSION_REQUIRED" });
}

function refreshUnavailable() {
  return new ApiError("Session refresh is temporarily unavailable.", 503);
}

async function redisCommand<T>(args: string[]) {
  try { return await sendBoundedRedisCommand<T>(args, 1000); }
  catch { throw refreshUnavailable(); }
}

function refreshKey(sessionHash: string) {
  return redisKey("session", `profile-refresh:${sessionHash}`);
}

function tokenPair(sessionHash: string, expiresAt: number, tokenId: string) {
  const refreshToken = jwt.sign({ exp: expiresAt }, signingKey, {
    algorithm, issuer, audience, subject: sessionHash, jwtid: tokenId,
    header: { alg: algorithm, typ: tokenType },
  });
  return { ...issueProfileAccessToken(sessionHash, expiresAt), refreshToken };
}

export async function startProfileTokenSession(sessionHash: string) {
  const sessionExpiresAt = new Date(Date.now() + renewableSessionLifetimeMs);
  const expiresAt = Math.floor(sessionExpiresAt.getTime() / 1000);
  const tokenId = randomUUID();
  const tokens = tokenPair(sessionHash, expiresAt, tokenId);
  const stored = await redisCommand<string | null>(["SET", refreshKey(sessionHash), tokenId, "NX", "EXAT", String(expiresAt)]);
  if (stored !== "OK") throw refreshUnavailable();
  return { tokens, sessionExpiresAt };
}

export function readProfileRefreshToken(refreshToken: unknown) {
  if (typeof refreshToken !== "string") return undefined;
  try {
    const { header, payload } = jwt.verify(refreshToken, signingKey, { algorithms: [algorithm], issuer, audience, complete: true });
    return header.typ === tokenType ? claims.safeParse(payload).data : undefined;
  } catch {
    return undefined;
  }
}

export async function rotateProfileTokenSession(refreshToken: unknown) {
  const grant = readProfileRefreshToken(refreshToken);
  if (!grant) throw invalidRefresh();
  const sessionExpiresAt = new Date(Date.now() + renewableSessionLifetimeMs);
  const expiresAt = Math.floor(sessionExpiresAt.getTime() / 1000);
  const tokenId = randomUUID();
  const tokens = tokenPair(grant.sub, expiresAt, tokenId);

  const session = await prisma.signupPassword.findUnique({
    where: {
      onboardingTokenHash: grant.sub,
      onboardingExpiresAt: { not: null },
      onboardingSetupOnly: false,
      detailsCompletedAt: { not: null },
      organization: { isNot: null },
      totpEnrollment: { isNot: null },
    },
    select: { email: true },
  });
  if (!session) throw invalidRefresh();
  const renewed = await redisCommand<number>(["EVAL", rotate, "1", refreshKey(grant.sub), grant.jti, tokenId, String(expiresAt)]);
  if (renewed !== 1) throw invalidRefresh();
  return { tokens, sessionExpiresAt };
}
