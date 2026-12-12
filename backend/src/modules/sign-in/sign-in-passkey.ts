import { createHash, randomBytes } from "node:crypto";
import { generateAuthenticationOptions, verifyAuthenticationResponse, type AuthenticationResponseJSON } from "@simplewebauthn/server";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { redisKey } from "../../database/redis.js";
import { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../utils/api-error.js";
import { onboardingCookieOptions } from "../onboarding/onboarding-credential.js";
import { claimPasskeyChallenge, issuePasskeyChallenge } from "../passkey/passkey-challenge.js";
import { credentialId, expectedOrigin, invalidPasskey, passkeyTransports, rpID } from "../passkey/webauthn.js";
import { finishAuthenticatedSignIn, finishVerifiedSignIn, lockAccount, withCurrentSignInAccount, type PendingSignIn } from "./sign-in-totp.js";

type Challenge = Awaited<ReturnType<typeof claimPasskeyChallenge>>;
const browserTokenPattern = /^[A-Za-z0-9_-]{43}$/;

export const passwordlessPasskeyCookie = "hrms_passwordless_passkey";
export const passwordlessPasskeyCookieOptions = {
  ...onboardingCookieOptions,
  path: `${env.API_PREFIX.replace(/\/+$/, "")}/sign-in/passkey`,
};

function target(pending: PendingSignIn) {
  return { key: pending.key, scope: "authentication" as const, account: pending.challenge.email };
}

function discoveryTarget(browser: string) {
  const digest = createHash("sha256").update(browser).digest("hex");
  return { key: redisKey("session", `passwordless-passkey:${digest}`), scope: "discovery" as const, account: "discoverable" };
}

export async function beginPasswordlessPasskey(cookie: unknown) {
  const browser = typeof cookie === "string" && browserTokenPattern.test(cookie)
    ? cookie : randomBytes(32).toString("base64url");
  const options = await generateAuthenticationOptions({ rpID, userVerification: "required" });
  const { ceremonyId, timeout } = await issuePasskeyChallenge(discoveryTarget(browser), options.challenge);
  return { browser, options: { ceremonyId, options: { ...options, timeout } } };
}

export function getPasskeyAvailability(pending: PendingSignIn) {
  return withCurrentSignInAccount(pending, async (tx) => {
    const passkey = await tx.passkeyCredential.findFirst({
      where: { accountEmail: pending.challenge.email },
      select: { credentialId: true },
    });
    return {
      passkeyOnly: !pending.challenge.enrollmentId,
      ...(pending.challenge.primary === "google" && { emailUnavailable: true }),
      hasPasskey: Boolean(passkey),
    };
  });
}

export async function passkeyAuthenticationOptions(pending: PendingSignIn) {
  const records = await withCurrentSignInAccount(pending, (tx) => tx.passkeyCredential.findMany({
    where: { accountEmail: pending.challenge.email },
    select: { credentialId: true, transports: true },
  }));
  if (!records.length) {
    throw new ApiError("This account has no registered passkey. Choose another method.", 422, undefined, {
      code: "PASSKEY_UNAVAILABLE",
    });
  }
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: "required",
    allowCredentials: records.map((record) => ({
      id: Buffer.from(record.credentialId).toString("base64url"),
      transports: passkeyTransports(record.transports),
    })),
  });
  const { ceremonyId, timeout } = await issuePasskeyChallenge(target(pending), options.challenge);
  return { ceremonyId, options: { ...options, timeout } };
}

async function verifyAndConsumePasskey(
  tx: Prisma.TransactionClient, email: string, id: ReturnType<typeof credentialId>, response: AuthenticationResponseJSON, claim: Challenge,
) {
  const record = await tx.passkeyCredential.findUnique({
    where: { credentialId: id, accountEmail: email },
  });
  if (!record || (response.response.userHandle != null &&
      response.response.userHandle !== Buffer.from(record.userHandle).toString("base64url"))) {
    throw invalidPasskey();
  }

  let result;
  try {
    result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: claim.challenge,
      expectedOrigin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: { id: response.id, publicKey: record.publicKey, counter: record.counter },
    });
  } catch {
    throw invalidPasskey();
  }
  const info = result.authenticationInfo;
  if (!result.verified || !info.userVerified ||
      (info.credentialDeviceType === "multiDevice") !== (record.deviceType === "MULTI_DEVICE")) {
    throw invalidPasskey();
  }

  await claim.consume();
  await tx.passkeyCredential.update({
    where: { credentialId: id, accountEmail: email },
    data: { counter: info.newCounter, backedUp: info.credentialBackedUp, lastUsedAt: new Date() },
  });
}

export async function confirmSignInPasskey(pending: PendingSignIn, ceremonyId: string, response: AuthenticationResponseJSON) {
  const claim = await claimPasskeyChallenge(target(pending), ceremonyId);
  try {
    return await withCurrentSignInAccount(pending, async (tx) => {
      await verifyAndConsumePasskey(tx, pending.challenge.email, credentialId(response), response, claim);
      return finishVerifiedSignIn(tx, pending);
    });
  } catch (error) {
    await claim.retire();
    throw error;
  }
}

export async function confirmPasswordlessPasskey(cookie: unknown, ceremonyId: string, response: AuthenticationResponseJSON) {
  if (typeof cookie !== "string" || !browserTokenPattern.test(cookie)) throw invalidPasskey();
  const claim = await claimPasskeyChallenge(discoveryTarget(cookie), ceremonyId);
  try {
    if (!response.response.userHandle) throw invalidPasskey();
    const id = credentialId(response);

    return await prisma.$transaction(async (tx) => {
      const owner = await tx.passkeyCredential.findUnique({
        where: { credentialId: id }, select: { accountEmail: true },
      });
      if (!owner || !await lockAccount(tx, owner.accountEmail)) throw invalidPasskey();

      // Re-read the credential under the account lock shared by sign-in and enrollment.
      await verifyAndConsumePasskey(tx, owner.accountEmail, id, response, claim);
      return finishAuthenticatedSignIn(tx, owner.accountEmail);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 8000 });
  } catch (error) {
    await claim.retire();
    throw error;
  }
}
