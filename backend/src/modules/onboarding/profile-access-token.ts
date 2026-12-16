import { hkdfSync, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { env } from "../../config/env.js";

const algorithm = "HS256";
const issuer = "hrms";
const audience = "hrms:account-profile";
const tokenType = "hrms-profile-access+jwt";
const accessTokenLifetime = 60 * 60;
const signingKey = Buffer.from(hkdfSync("sha256", Buffer.from(env.EMAIL_OTP_HASH_KEY, "hex"), "",
  "hrms:profile-access-token:v1", 32));
const claims = z.object({ sub: z.string().regex(/^[a-f0-9]{64}$/), exp: z.int() });

export function issueProfileAccessToken(sessionHash: string, sessionExpiresAt: number) {
  const now = Math.floor(Date.now() / 1000);
  const exp = Math.min(now + accessTokenLifetime, sessionExpiresAt);
  const accessToken = jwt.sign({ iat: now, exp }, signingKey, {
    algorithm, issuer, audience, subject: sessionHash, jwtid: randomUUID(),
    header: { alg: algorithm, typ: tokenType },
  });
  return { accessToken, tokenType: "Bearer", expiresIn: exp - now };
}

export function profileAccessTokenSessionHash(authorization: string) {
  const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(authorization)?.[1];
  if (!token) return undefined;

  try {
    const { header, payload } = jwt.verify(token, signingKey, { algorithms: [algorithm], issuer, audience, complete: true });
    if (header.typ !== tokenType) return undefined;
    return claims.safeParse(payload).data?.sub;
  } catch {
    return undefined;
  }
}
