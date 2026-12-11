import { generateAuthenticationOptions, verifyAuthenticationResponse, type AuthenticationResponseJSON } from "@simplewebauthn/server";
import { ApiError } from "../../utils/api-error.js";
import { claimPasskeyChallenge, issuePasskeyChallenge } from "../passkey/passkey-challenge.js";
import { credentialId, expectedOrigin, invalidPasskey, passkeyTransports, rpID } from "../passkey/webauthn.js";
import { finishVerifiedSignIn, withCurrentSignInAccount, type PendingSignIn } from "./sign-in-totp.js";

function target(pending: PendingSignIn) {
  return { key: pending.key, scope: "authentication" as const, account: pending.challenge.email };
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

export async function confirmSignInPasskey(pending: PendingSignIn, ceremonyId: string, response: AuthenticationResponseJSON) {
  const claim = await claimPasskeyChallenge(target(pending), ceremonyId);
  try {
    return await withCurrentSignInAccount(pending, async (tx) => {
      const id = credentialId(response);
      const record = await tx.passkeyCredential.findUnique({
        where: { credentialId: id, accountEmail: pending.challenge.email },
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
        where: { credentialId: id, accountEmail: record.accountEmail },
        data: { counter: info.newCounter, backedUp: info.credentialBackedUp, lastUsedAt: new Date() },
      });
      return finishVerifiedSignIn(tx, pending);
    });
  } catch (error) {
    await claim.retire();
    throw error;
  }
}
