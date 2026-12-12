import { randomBytes } from "node:crypto";
import { generateRegistrationOptions, verifyRegistrationResponse, type RegistrationResponseJSON } from "@simplewebauthn/server";
import { prisma } from "../../database/prisma.js";
import { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../utils/api-error.js";
import { claimPasskeyChallenge, issuePasskeyChallenge } from "../passkey/passkey-challenge.js";
import { credentialId, expectedOrigin, invalidPasskey, passkeyTransports, rpID, rpName } from "../passkey/webauthn.js";
import { onboardingDigest } from "./onboarding-credential.js";
import { enrollmentProofRequired, readPasskeyEnrollmentGrant } from "./passkey-enrollment-grant.js";

function sessionRequired() {
  return new ApiError("Your session expired. Sign in again to register a passkey.", 401, undefined, {
    code: "PASSKEY_SESSION_REQUIRED",
  });
}

export async function findPasskeyEnrollmentSession(cookie: unknown, grantCookie: unknown) {
  if (typeof cookie !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(cookie)) throw sessionRequired();
  const digest = onboardingDigest(cookie);
  const account = await prisma.signupPassword.findUnique({
    where: { onboardingTokenHash: digest, onboardingExpiresAt: { gt: new Date() }, detailsCompletedAt: { not: null } },
    select: { email: true, onboardingSetupOnly: true },
  });
  if (!account) throw sessionRequired();
  if (account.onboardingSetupOnly) {
    throw new ApiError("Set up your authenticator app to finish security setup.", 403, undefined, {
      code: "PASSKEY_AUTHENTICATOR_SETUP_REQUIRED",
    });
  }
  const grant = await readPasskeyEnrollmentGrant(grantCookie, digest);
  return { account: account.email, digest, grantCookie, key: `${grant.key}:registration`, scope: "registration" as const };
}

type EnrollmentSession = Awaited<ReturnType<typeof findPasskeyEnrollmentSession>>;

async function withEnrollmentAccount<T>(session: EnrollmentSession, operation: (
  tx: Prisma.TransactionClient, expiresAt: Date
) => Promise<T>) {
  return prisma.$transaction(async (tx) => {
    const [account] = await tx.$queryRaw<{ onboardingExpiresAt: Date | null }[]>`
      SELECT onboardingExpiresAt FROM signup_passwords
      WHERE email = ${session.account} AND onboardingTokenHash = ${session.digest}
      AND detailsCompletedAt IS NOT NULL FOR UPDATE`;
    if (!account?.onboardingExpiresAt || account.onboardingExpiresAt.getTime() <= Date.now()) throw sessionRequired();
    const grant = await readPasskeyEnrollmentGrant(session.grantCookie, session.digest);
    const state = await tx.signupPassword.findUniqueOrThrow({
      where: { email: session.account },
      select: {
        organization: { select: { id: true } },
        totpEnrollment: { select: { id: true } },
        passkeys: { take: 1, select: { credentialId: true } },
      },
    });
    if (!state.organization) {
      throw new ApiError("Set up your workspace before adding a passkey.", 403, undefined, { code: "PASSKEY_WORKSPACE_REQUIRED" });
    }
    if (grant.proof !== "factor" && (state.totpEnrollment || state.passkeys.length)) throw enrollmentProofRequired();
    return operation(tx, new Date(Math.min(account.onboardingExpiresAt.getTime(), grant.expiresAt)));
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 8000 });
}

export function verifyPasskeyEnrollmentAuthorization(session: EnrollmentSession) {
  return withEnrollmentAccount(session, async () => {});
}

export async function passkeyRegistrationOptions(session: EnrollmentSession) {
  const { records, expiresAt } = await withEnrollmentAccount(session, async (tx, expiresAt) => ({
    records: await tx.passkeyCredential.findMany({
      where: { accountEmail: session.account },
      select: { credentialId: true, userHandle: true, transports: true },
    }),
    expiresAt,
  }));

  const handle = Buffer.from(records[0]?.userHandle ?? randomBytes(32));
  const options = await generateRegistrationOptions({
    rpID, rpName, userID: handle, userName: session.account, attestationType: "none",
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    excludeCredentials: records.map((record) => ({
      id: Buffer.from(record.credentialId).toString("base64url"),
      transports: passkeyTransports(record.transports),
    })),
  });
  const { ceremonyId, timeout } = await issuePasskeyChallenge(session, options.challenge, {
    userHandle: handle.toString("base64url"), sessionExpiresAt: expiresAt.getTime(),
  });
  return { ceremonyId, options: { ...options, timeout } };
}

export async function confirmPasskeyRegistration(session: EnrollmentSession, ceremonyId: string, response: RegistrationResponseJSON) {
  const claim = await claimPasskeyChallenge(session, ceremonyId);
  try {
    const id = credentialId(response);
    let result;
    try {
      result = await verifyRegistrationResponse({
        response, expectedChallenge: claim.challenge, expectedOrigin, expectedRPID: rpID,
        requireUserPresence: true, requireUserVerification: true,
      });
    } catch {
      throw invalidPasskey();
    }
    const info = result.registrationInfo;
    if (!result.verified || !info || !info.userVerified || info.credential.id !== response.id ||
        info.credential.publicKey.byteLength > 65_535 || !claim.userHandle) throw invalidPasskey();
    const handle = Buffer.from(claim.userHandle, "base64url");
    await withEnrollmentAccount(session, async (tx) => {
      const previous = await tx.passkeyCredential.findFirst({
        where: { accountEmail: session.account }, select: { userHandle: true },
      });
      if (previous && !handle.equals(previous.userHandle)) {
        throw new ApiError("Start a new passkey attempt.", 409, undefined, { code: "PASSKEY_ENROLLMENT_CHANGED" });
      }
      await claim.consume();
      await readPasskeyEnrollmentGrant(session.grantCookie, session.digest, true);
      await tx.passkeyCredential.create({ data: {
        credentialId: id, accountEmail: session.account, userHandle: handle, publicKey: info.credential.publicKey,
        counter: info.credential.counter, transports: passkeyTransports(info.credential.transports),
        deviceType: info.credentialDeviceType === "multiDevice" ? "MULTI_DEVICE" : "SINGLE_DEVICE",
        backedUp: info.credentialBackedUp,
      } });
    });
  } catch (error) {
    await claim.retire();
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new ApiError("This passkey cannot be added again.", 409, undefined, { code: "PASSKEY_ALREADY_REGISTERED" });
    }
    throw error;
  }
}
