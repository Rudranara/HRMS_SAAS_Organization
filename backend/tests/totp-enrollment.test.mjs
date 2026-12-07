import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, mock, test } from "node:test";
import { hash } from "argon2";
import { generate, generateURI } from "otplib";
import { PNG } from "pngjs";
import QRCode from "qrcode";
import "dotenv/config";

const database = new URL(process.env.DATABASE_URL);
assert.equal(database.hostname, "127.0.0.1");
assert.equal(database.port, "33317", "Run against a disposable MariaDB instance on port 33317");
assert.equal(database.pathname, "/hrms_saas_organization");
const redisUrl = new URL(process.env.REDIS_URL);
assert.equal(redisUrl.hostname, "127.0.0.1");
assert.equal(redisUrl.pathname, "/15", "Run against the dedicated Redis test database");
const origin = "http://localhost:3001";
process.env.FRONTEND_URL = origin;
process.env.LOG_LEVEL = "silent";
process.env.REDIS_KEY_PREFIX = `hrms:test:totp:${randomUUID()}:`;
process.env.TOTP_ACTIVE_KEY_ID = "current";
process.env.TOTP_ENCRYPTION_KEYS = JSON.stringify({
  current: randomBytes(32).toString("hex"),
  previous: randomBytes(32).toString("hex"),
});

const databaseModule = await import("../dist/database/prisma.js");
const { prisma } = databaseModule;
let rollbackTransaction = false;
const transaction = prisma.$transaction.bind(prisma);
const prismaWithFailure = new Proxy(prisma, {
  get(target, name) {
    if (name === "$transaction" && rollbackTransaction) {
      return (callback, options) => transaction(async (tx) => {
        await callback(tx);
        throw new Error("Simulated transaction rollback");
      }, options);
    }
    return Reflect.get(target, name, target);
  },
});
mock.module(new URL("../dist/database/prisma.js", import.meta.url), {
  exports: { ...databaseModule, prisma: prismaWithFailure },
});
const { redis, connectRedis, disconnectRedis } = await import("../dist/database/redis.js");
const { default: app } = await import("../dist/app.js");
const { issueOnboardingCredential } = await import("../dist/modules/onboarding/onboarding-credential.js");
const { completePasswordReset } = await import("../dist/modules/email-verification/email-verification.service.js");
const { issuePasswordResetCredential } = await import("../dist/modules/password-reset/reset-credential.js");
const { authenticatorQr, decryptTotpSecret, encryptTotpSecret, matchedTotpStep, newTotpSecret } =
  await import("../dist/modules/onboarding/totp-secret.js");
const { totpBinding } = await import("../dist/modules/onboarding/totp-challenge.js");

await connectRedis();
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const base = `http://127.0.0.1:${server.address().port}/api/v1/onboarding/totp`;
after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  disconnectRedis();
  await prisma.$disconnect();
});

const password = randomBytes(20).toString("hex");
const passwordHash = await hash(password);
const codeFor = (secret, epoch) => generate({ secret, algorithm: "sha1", period: 30, digits: 6, ...(epoch === undefined ? {} : { epoch }) });
const setup = (owner, action = "start", grant) => request("/enrollment", owner, grant,
  action === "resume" ? { action } : { action, password });
const confirm = (owner, grant, enrollmentId, code) => request("/enrollment/confirm", owner, grant, { enrollmentId, code });

async function account({ workspace = true, expired = false } = {}) {
  const email = `totp-test-${randomUUID()}@example.com`;
  const onboarding = issueOnboardingCredential();
  await prisma.signupPassword.create({
    data: { email, passwordHash, detailsCompletedAt: new Date(), ...onboarding.data,
      ...(expired && { onboardingExpiresAt: new Date(0) }) },
  });
  if (workspace) await prisma.organization.create({ data: { name: "TOTP test", slug: randomUUID(), ownerEmail: email } });
  return { email, cookie: `hrms_workspace_onboarding=${onboarding.token}` };
}

async function request(path, owner, grant, body, options = {}) {
  const response = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: {
      Origin: options.origin ?? origin,
      Cookie: [owner?.cookie, grant].filter(Boolean).join("; "),
      ...(body && { "Content-Type": options.contentType ?? "application/json" }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  assert.match(response.headers.get("cache-control"), /no-store/);
  return { status: response.status, headers: response.headers, ...await response.json() };
}

function enrollmentGrant(result) {
  const cookie = result.headers.getSetCookie().find((entry) => entry.startsWith("hrms_totp_enrollment="));
  assert.ok(cookie, "The server must set the scoped enrollment cookie");
  assert.match(cookie, /Path=\/api\/v1\/onboarding\/totp;.*HttpOnly; SameSite=Lax/);
  return cookie.split(";")[0];
}

async function resetPassword(owner) {
  const now = new Date();
  const recipientKey = createHash("sha256").update(`password-reset:${owner.email}`).digest("hex");
  const grant = issuePasswordResetCredential(now);
  await prisma.emailVerificationRecipient.create({ data: { key: recipientKey } });
  await prisma.emailVerificationChallenge.create({ data: {
    recipientKey, email: owner.email, purpose: "PASSWORD_RESET", deliveryStatus: "ACCEPTED", verificationStatus: "VERIFIED",
    expiresAt: grant.expiresAt, registrationHash: grant.hash, registrationExpiresAt: grant.expiresAt, verifiedAt: now,
  } });
  await completePasswordReset(grant.token, randomBytes(20).toString("hex"));
}

test("RFC 6238 vectors, exact past/current steps, and leading zeros", async () => {
  const secret = Buffer.from("12345678901234567890", "ascii");
  const base32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  for (const [epoch, expected] of [
    [59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"],
    [1234567890, "89005924"], [2000000000, "69279037"], [20000000000, "65353130"],
  ]) {
    assert.equal(await generate({ secret, epoch, algorithm: "sha1", digits: 8 }), expected);
    assert.equal(await matchedTotpStep(base32, expected.slice(-6), epoch * 1000), BigInt(Math.floor(epoch / 30)));
  }
  assert.equal(await matchedTotpStep(base32, "287082", 60_000), 1n);
  assert.equal(await matchedTotpStep(base32, "287082", 90_000), null);
  assert.equal(await matchedTotpStep(base32, await codeFor(base32, 60), 59_999), null);
  assert.equal(await matchedTotpStep(base32, "05924", 1234567890000), null);
});

test("random Base32 seeds, QR payload equivalence, and authenticated encryption", async () => {
  const secrets = Array.from({ length: 16 }, newTotpSecret);
  assert.equal(new Set(secrets).size, secrets.length);
  assert.ok(secrets.every((secret) => /^[A-Z2-7]{32}$/.test(secret)));
  const secret = secrets[0];
  const email = "test+qr@example.com";
  const uri = generateURI({ secret, label: email, issuer: "HRMS Cloud", algorithm: "sha1", digits: 6, period: 30 });
  assert.equal(new URL(uri).searchParams.get("secret"), secret);
  assert.equal(decodeURIComponent(new URL(uri).pathname), `/HRMS Cloud:${email}`);
  const matrix = QRCode.create(uri, { errorCorrectionLevel: "M" }).modules;
  const image = PNG.sync.read(Buffer.from((await authenticatorQr(secret, email)).split(",")[1], "base64"));
  const dimension = (matrix.size + 8) * 6;
  assert.equal(image.width, dimension);
  assert.equal(image.height, dimension);
  for (let row = 0; row < matrix.size + 8; row++) {
    for (let col = 0; col < matrix.size + 8; col++) {
      const inside = row >= 4 && row < matrix.size + 4 && col >= 4 && col < matrix.size + 4;
      const dark = inside && matrix.get(row - 4, col - 4);
      assert.equal(image.data[((row * 6 + 3) * image.width + col * 6 + 3) * 4], dark ? 0 : 255);
    }
  }
  const binding = { accountEmail: email, enrollmentId: randomUUID(), purpose: "pending" };
  const encrypted = encryptTotpSecret(secret, binding);
  assert.notDeepEqual(encrypted.envelope, encryptTotpSecret(secret, binding).envelope);
  assert.ok(!encrypted.envelope.includes(Buffer.from(secret)));
  assert.equal(decryptTotpSecret(encrypted.envelope, encrypted.keyId, binding), secret);
  assert.throws(() => decryptTotpSecret(encrypted.envelope, "unknown", binding));
  assert.throws(() => decryptTotpSecret(encrypted.envelope, encrypted.keyId, { ...binding, purpose: "confirmed" }));
  assert.throws(() => decryptTotpSecret(encrypted.envelope, encrypted.keyId, { ...binding, accountEmail: "another@example.com" }));
  const altered = Buffer.from(encrypted.envelope);
  altered[altered.length - 1] ^= 1;
  assert.throws(() => decryptTotpSecret(altered, encrypted.keyId, binding));
});

test("authorization, fresh passwords, origin and JSON restrictions", async () => {
  assert.equal((await request("/status")).code, "ONBOARDING_SESSION_REQUIRED");
  assert.equal((await request("/status", await account({ expired: true }))).code, "ONBOARDING_SESSION_REQUIRED");
  assert.equal((await request("/status", await account({ workspace: false }))).code, "WORKSPACE_REQUIRED");
  const owner = await account();
  assert.equal((await request("/enrollment", owner, null, { action: "start", password }, { origin: "https://other.example" })).code, "TOTP_ORIGIN_REQUIRED");
  assert.equal((await request("/enrollment", owner, null, { action: "start", password }, { contentType: "text/plain" })).code, "TOTP_JSON_REQUIRED");
  assert.equal((await request("/enrollment", owner, null, { action: "start", password: "incorrect" })).code, "TOTP_REAUTH_REQUIRED");
  assert.equal((await request("/enrollment", owner, null, { action: "start", password, email: "someone@example.com" })).status, 422);
});

test("resumes without rotation, binds both grants, and confirms once with a saved replay step", async () => {
  const owner = await account();
  const other = await account();
  const started = await request("/enrollment", owner, null, { action: "start" });
  assert.equal(started.status, 200);
  const grant = enrollmentGrant(started);
  const { enrollmentId, manualKey } = started.data;
  assert.deepEqual((await request("/status", owner)).data, { state: "pending" });
  const status = await request("/status", owner, grant);
  assert.deepEqual(Object.keys(status.data).sort(), ["expiresAt", "state"]);
  assert.equal((await setup(owner, "resume", grant)).data.manualKey, manualKey);
  assert.equal((await setup(owner)).code, "TOTP_ENROLLMENT_IN_PROGRESS");
  assert.equal((await setup(other, "resume", grant)).status, 410);
  assert.equal((await confirm(owner, null, enrollmentId, await codeFor(manualKey))).code, "TOTP_REAUTH_REQUIRED");
  const redisKey = `${process.env.REDIS_KEY_PREFIX}totp-enrollment:${totpBinding("account", owner.email)}`;
  const pending = await redis.get(redisKey);
  assert.ok(!pending.includes(manualKey) && !pending.includes(owner.email));
  assert.ok(await redis.pTTL(redisKey) <= 600_000);
  const before = Date.now();
  const code = await codeFor(manualKey, Math.floor(before / 1000));
  const results = await Promise.all([confirm(owner, grant, enrollmentId, code), confirm(owner, grant, enrollmentId, code)]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
  assert.deepEqual(results.find((result) => result.status === 200).data, { state: "enrolled" });
  assert.match(results.find((result) => result.status === 200).headers.getSetCookie()[0], /Expires=Thu, 01 Jan 1970/);
  const enrolled = await prisma.signupTotpEnrollment.findUniqueOrThrow({ where: { accountEmail: owner.email } });
  assert.equal(enrolled.id, enrollmentId);
  assert.equal(enrolled.lastAcceptedStep, await matchedTotpStep(manualKey, code, before));
  assert.ok(!Buffer.from(enrolled.secretEnvelope).includes(Buffer.from(manualKey)));
  assert.deepEqual((await request("/status", owner)).data, { state: "enrolled" });
  assert.equal((await setup(owner, "restart")).code, "TOTP_ALREADY_ENROLLED");
  await resetPassword(owner);
  assert.equal((await request("/status", owner, grant)).code, "ONBOARDING_SESSION_REQUIRED");
  assert.equal((await prisma.signupTotpEnrollment.findUniqueOrThrow({ where: { accountEmail: owner.email } })).id, enrollmentId);
});

test("restart invalidates the old challenge and cannot reset the account attempt budget", async () => {
  const owner = await account();
  let started = await setup(owner);
  const oldGrant = enrollmentGrant(started);
  for (let round = 0; round < 2; round++) {
    const grant = enrollmentGrant(started);
    const { enrollmentId, manualKey } = started.data;
    const invalidCode = (await codeFor(manualKey)) === "111111" ? "222222" : "111111";
    for (let attempt = 0; attempt < 5; attempt++) {
      const result = await confirm(owner, grant, enrollmentId, invalidCode);
      assert.equal(result.code, attempt === 4 ? "TOTP_ATTEMPTS_EXHAUSTED" : "TOTP_CODE_INVALID");
    }
    started = await setup(owner, "restart");
    assert.equal(started.status, 200);
    assert.notEqual(started.data.manualKey, manualKey);
  }
  assert.equal((await setup(owner, "resume", oldGrant)).code, "TOTP_REAUTH_REQUIRED");
  assert.equal((await confirm(owner, enrollmentGrant(started), started.data.enrollmentId, "111111")).code, "TOTP_RATE_LIMIT");
});

test("expired Redis challenge and replaced onboarding grant fail closed", async () => {
  const owner = await account();
  const started = await setup(owner);
  const grant = enrollmentGrant(started);
  const key = `${process.env.REDIS_KEY_PREFIX}totp-enrollment:${totpBinding("account", owner.email)}`;
  await redis.pExpire(key, 1);
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.equal((await setup(owner, "resume", grant)).code, "TOTP_ENROLLMENT_EXPIRED");
  const pending = await setup(owner, "restart");
  const signIn = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/sign-in`, {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ email: owner.email, password, continue: "authenticator" }),
  });
  assert.deepEqual((await signIn.json()).data, { next: "authenticator" });
  assert.equal((await setup(owner, "resume", enrollmentGrant(pending))).code, "ONBOARDING_SESSION_REQUIRED");
  const cookies = signIn.headers.getSetCookie();
  const replacement = { ...owner, cookie: cookies[0].split(";")[0] };
  assert.equal((await setup(replacement, "resume", enrollmentGrant(pending))).code, "TOTP_REAUTH_REQUIRED");
  assert.deepEqual((await request("/status", replacement)).data, { state: "not_started" });

  const qr = await request("/enrollment", replacement, null, { action: "start" });
  assert.equal(qr.status, 200);
  assert.match(qr.data.qrDataUrl, /^data:image\/png;base64,/);
  assert.notEqual(qr.data.enrollmentId, pending.data.enrollmentId);
  assert.equal((await setup(replacement, "resume", enrollmentGrant(qr))).data.enrollmentId, qr.data.enrollmentId);

  const restarted = await request("/enrollment", replacement, null, { action: "restart" });
  assert.equal(restarted.status, 200);
  assert.match(restarted.data.qrDataUrl, /^data:image\/png;base64,/);
  assert.notEqual(restarted.data.enrollmentId, qr.data.enrollmentId);
});

test("a restart racing confirmation cannot overwrite a durable factor", async () => {
  const owner = await account();
  const pending = await setup(owner);
  const { enrollmentId, manualKey } = pending.data;
  const code = await codeFor(manualKey);
  const [confirmation, restart] = await Promise.all([
    confirm(owner, enrollmentGrant(pending), enrollmentId, code),
    setup(owner, "restart"),
  ]);
  assert.equal(Number(confirmation.status === 200) + Number(restart.status === 200), 1);
  const saved = await prisma.signupTotpEnrollment.findUnique({ where: { accountEmail: owner.email } });
  assert.equal(saved?.id ?? null, confirmation.status === 200 ? enrollmentId : null);
});

test("password reset racing confirmation serializes with the account lock", async () => {
  const owner = await account();
  const pending = await setup(owner);
  const { enrollmentId, manualKey } = pending.data;
  const code = await codeFor(manualKey);
  const [confirmation] = await Promise.all([
    confirm(owner, enrollmentGrant(pending), enrollmentId, code),
    resetPassword(owner),
  ]);
  assert.ok(confirmation.status === 200 || confirmation.code === "ONBOARDING_SESSION_REQUIRED");
  assert.equal((await request("/status", owner)).code, "ONBOARDING_SESSION_REQUIRED");
  const saved = await prisma.signupTotpEnrollment.findUnique({ where: { accountEmail: owner.email } });
  assert.equal(saved?.id ?? null, confirmation.status === 200 ? enrollmentId : null);
});

test("Redis timeout and database commit failure fail closed, and cleanup failure preserves success", async () => {
  const owner = await account();
  const pending = await setup(owner);
  const { enrollmentId, manualKey } = pending.data;
  const originalSend = redis.sendCommand.bind(redis);
  let redisUnavailable = true;
  const redisMock = mock.method(redis, "sendCommand", async (args, options) => {
    if (args[0] === "GET" && args[1]?.includes(":totp-enrollment:")) {
      if (redisUnavailable) throw new Error("Simulated Redis outage");
      await new Promise((resolve) => setTimeout(resolve, 1100));
    }
    return originalSend(args, options);
  });
  try {
    assert.equal((await request("/status", owner, enrollmentGrant(pending))).code, "TOTP_UNAVAILABLE");
    redisUnavailable = false;
    assert.equal((await confirm(owner, enrollmentGrant(pending), enrollmentId, await codeFor(manualKey))).code, "TOTP_UNAVAILABLE");
  } finally {
    redisMock.mock.restore();
  }
  rollbackTransaction = true;
  try {
    assert.equal((await confirm(owner, enrollmentGrant(pending), enrollmentId, await codeFor(manualKey))).code, "TOTP_UNAVAILABLE");
    assert.equal(await prisma.signupTotpEnrollment.count({ where: { accountEmail: owner.email } }), 0);
  } finally {
    rollbackTransaction = false;
  }

  const another = await account();
  const final = await setup(another);
  const cleanupMock = mock.method(redis, "sendCommand", (args, options) => {
    if (args[0] === "EVAL" && args[3]?.includes(":totp-enrollment:") && args[5] === "") {
      throw new Error("Simulated Redis cleanup failure");
    }
    return originalSend(args, options);
  });
  try {
    assert.equal((await confirm(another, enrollmentGrant(final), final.data.enrollmentId, await codeFor(final.data.manualKey))).status, 200);
    // A browser that never saw the response can resolve the durable state without a seed.
    assert.deepEqual((await request("/status", another)).data, { state: "enrolled" });
  } finally {
    cleanupMock.mock.restore();
  }
});
