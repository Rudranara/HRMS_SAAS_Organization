import { createPublicKey, type KeyObject } from "node:crypto";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/api-error.js";

const tokenEndpoint = "https://oauth2.googleapis.com/token";
const keysEndpoint = "https://www.googleapis.com/oauth2/v3/certs";
const tokenResponse = z.object({ id_token: z.string().min(1).max(16384) });
const signingKeys = z.object({ keys: z.array(z.object({
  kid: z.string(), kty: z.literal("RSA"), alg: z.literal("RS256"), use: z.literal("sig"),
  n: z.string(), e: z.string(),
})).min(1) });
const identityClaims = z.object({
  sub: z.string().regex(/^[\x21-\x7e]{1,255}$/),
  aud: z.string(),
  azp: z.string().optional(),
  exp: z.number().int(),
  iat: z.number().int(),
  nonce: z.string(),
  email: z.email().max(254),
  email_verified: z.boolean(),
  hd: z.string().min(1).optional(),
  given_name: z.string().optional(),
  family_name: z.string().optional(),
});

let cachedKeys: { keys: Map<string, KeyObject>; expiresAt: number; refreshedAt: number } | undefined;
let refreshing: Promise<NonNullable<typeof cachedKeys>> | undefined;

export function googleUnavailable() {
  return new ApiError("Google signup is temporarily unavailable. Try again shortly.", 503);
}

function invalidIdentity() {
  return new ApiError("Google identity could not be verified. Try signing up again.", 401, undefined, { code: "GOOGLE_IDENTITY_INVALID" });
}

async function fetchSigningKeys() {
  try {
    const response = await fetch(keysEndpoint, { redirect: "error", signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw googleUnavailable();
    const { keys } = signingKeys.parse(await response.json());
    const maxAge = Number(/\bmax-age=(\d+)/i.exec(response.headers.get("cache-control") ?? "")?.[1] ?? 0);
    const age = Number(response.headers.get("age") ?? 0);
    const now = Date.now();
    return cachedKeys = {
      keys: new Map(keys.map(({ kid, kty, n, e }) => [kid, createPublicKey({ key: { kty, n, e }, format: "jwk" })])),
      refreshedAt: now,
      expiresAt: now + Math.max(0, Math.min(3600, maxAge - age)) * 1000,
    };
  } catch {
    throw googleUnavailable();
  }
}

async function signingKey(kid: string) {
  const now = Date.now();
  if (cachedKeys && cachedKeys.expiresAt > now) {
    const hit = cachedKeys.keys.get(kid);
    if (hit) return hit;
    if (now - cachedKeys.refreshedAt < 10_000) throw invalidIdentity();
  }
  refreshing ??= fetchSigningKeys().finally(() => { refreshing = undefined; });
  const key = (await refreshing).keys.get(kid);
  if (!key) throw invalidIdentity();
  return key;
}

export function googleConfiguration() {
  const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret, GOOGLE_REDIRECT_URI: redirectUri } = env;
  if (!clientId || !clientSecret || !redirectUri) throw googleUnavailable();
  return { clientId, clientSecret, redirectUri };
}

export async function exchangeGoogleCode(code: string, verifier: string, nonce: string) {
  const { clientId, clientSecret, redirectUri } = googleConfiguration();
  let token: string;
  try {
    const response = await fetch(tokenEndpoint, {
      method: "POST",
      body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret,
        redirect_uri: redirectUri, grant_type: "authorization_code", code_verifier: verifier }),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status >= 500) throw googleUnavailable();
    if (!response.ok) throw invalidIdentity();
    const result = tokenResponse.safeParse(await response.json());
    if (!result.success) throw invalidIdentity();
    token = result.data.id_token;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw googleUnavailable();
  }

  const decoded = jwt.decode(token, { complete: true });
  if (!decoded?.header.kid || decoded.header.alg !== "RS256") throw invalidIdentity();
  const key = await signingKey(decoded.header.kid);
  let claims: z.infer<typeof identityClaims>;
  try {
    claims = identityClaims.parse(jwt.verify(token, key, {
      algorithms: ["RS256"], issuer: ["https://accounts.google.com", "accounts.google.com"], audience: clientId,
    }));
  } catch {
    throw invalidIdentity();
  }
  if (claims.aud !== clientId || (claims.azp !== undefined && claims.azp !== clientId) ||
      claims.nonce !== nonce || claims.iat > Math.floor(Date.now() / 1000) + 60) throw invalidIdentity();
  const email = claims.email.toLowerCase();
  if (!claims.email_verified || (!email.endsWith("@gmail.com") && !claims.hd)) {
    throw new ApiError("Use a Gmail or Google Workspace address that Google can verify.", 422, undefined, { code: "GOOGLE_EMAIL_UNVERIFIED" });
  }
  return { subject: Buffer.from(claims.sub, "ascii"), email, givenName: claims.given_name, familyName: claims.family_name };
}
