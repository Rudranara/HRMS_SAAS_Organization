import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { hash } from "argon2";
import { generate } from "otplib";

export async function startPasskeyFixture(origin, port = 0) {
  const database = new URL(process.env.DATABASE_URL);
  assert.equal(database.host, "127.0.0.1:33317");
  assert.equal(database.pathname, "/hrms_saas_organization");
  assert.equal(process.env.REDIS_URL, "redis://127.0.0.1:36379/15");
  Object.assign(process.env, {
    NODE_ENV: "test",
    FRONTEND_URL: origin,
    LOG_LEVEL: "silent",
    REDIS_KEY_PREFIX: `hrms:test:passkey:${randomUUID()}:`,
    TOTP_ACTIVE_KEY_ID: "fixture",
    TOTP_ENCRYPTION_KEYS: JSON.stringify({ fixture: randomBytes(32).toString("hex") }),
    SMS_LIVE_ENABLED: "false",
  });
  const { prisma } = await import("../dist/database/prisma.js");
  const { redis, connectRedis, disconnectRedis } = await import("../dist/database/redis.js");
  const { default: app } = await import("../dist/app.js");
  const { issueOnboardingCredential } = await import("../dist/modules/onboarding/onboarding-credential.js");
  const { encryptTotpSecret, newTotpSecret } = await import("../dist/modules/onboarding/totp-secret.js");
  const { hashRecoveryCode } = await import("../dist/modules/onboarding/recovery-code.js");
  await connectRedis();
  const server = app.listen(port, "127.0.0.1");
  await once(server, "listening");
  const api = `http://localhost:${server.address().port}/api/v1`;
  const password = randomBytes(18).toString("base64url");
  const passwordHash = await hash(password);
  const recoveryCode = "ABCD-EFGH-JKLM";
  const accounts = [];

  function codeAt(secret, epoch) {
    return generate({ secret, algorithm: "sha1", period: 30, digits: 6, epoch });
  }

  return {
    api, origin, prisma, redis, recoveryCode,
    authenticatorCode: (secret, offsetSeconds = 0) => codeAt(secret, Math.floor(Date.now() / 1000) + offsetSeconds),
    async account(enrolled = true, workspace = true) {
      const email = `passkey-${randomUUID()}@example.com`;
      accounts.push(email);
      const onboarding = issueOnboardingCredential();
      await prisma.signupPassword.create({ data: {
        email, passwordHash, detailsCompletedAt: new Date(), ...onboarding.data,
      } });
      if (workspace) await prisma.organization.create({ data: {
        id: randomUUID(), name: "Passkey fixture", slug: randomUUID(), ownerEmail: email,
      } });
      const secret = newTotpSecret();
      if (enrolled) {
        const id = randomUUID();
        const { envelope, keyId } = encryptTotpSecret(secret, { accountEmail: email, enrollmentId: id, purpose: "confirmed" });
        await prisma.signupTotpEnrollment.create({ data: {
          id, accountEmail: email, encryptionKeyId: keyId, secretEnvelope: envelope, lastAcceptedStep: 0n,
          recoveryCodeHashes: [hashRecoveryCode(id, recoveryCode)],
        } });
      }
      return {
        email, password, onboarding: onboarding.token,
        code: () => codeAt(secret, Math.floor(Date.now() / 1000)),
        previousCode: () => codeAt(secret, Math.floor(Date.now() / 1000) - 30),
      };
    },
    pendingKey(cookie) {
      const token = cookie.split("=")[1];
      const digest = createHash("sha256").update(token).digest("hex");
      return `${process.env.REDIS_KEY_PREFIX}session:sign-in-totp:${digest}`;
    },
    passwordlessKey(cookie) {
      const digest = createHash("sha256").update(cookie.split("=")[1]).digest("hex");
      return `${process.env.REDIS_KEY_PREFIX}session:passwordless-passkey:${digest}`;
    },
    async close() {
      await new Promise((resolve) => server.close(resolve));
      try {
        await prisma.organization.deleteMany({ where: { ownerEmail: { in: accounts } } });
        await prisma.signupPassword.deleteMany({ where: { email: { in: accounts } } });
      } finally {
        disconnectRedis();
        await prisma.$disconnect();
      }
    },
  };
}
