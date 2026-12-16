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
const digitalSmsUrl = "https://sms.digitalsms.net/api/v3/sendsms";
const dltFixture = "Dear user, your One Time Password (OTP) for login to MyAttendance (by MAISON) is {#var#}. Please do not share this OTP with anyone. It is valid for 10 minutes.";
const realFetch = globalThis.fetch;
mock.method(globalThis, "fetch", (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname === "sms.digitalsms.net") throw new Error("Live Digital SMS requests are disabled in tests");
  return realFetch(input, options);
});
Object.assign(process.env, {
  SMS_PROVIDER: "digitalsms",
  SMS_API_URL: digitalSmsUrl,
  SMS_API_TOKEN: "fixture|token",
  SMS_SENDER_ID: "MTINPL",
  SMS_ENTITY_ID: "1000000000000000000",
  SMS_DLT_TEMPLATE_ID: "2000000000000000000",
  SMS_DLT_TEMPLATE: dltFixture,
  SMS_OTP_HASH_KEY: randomBytes(32).toString("hex"),
  SMS_LIVE_ENABLED: "true",
});
const { env } = await import("../dist/config/env.js");
const digitalSms = await import("../dist/modules/sign-in-sms/digital-sms.js");
const mockSmsRequests = [];
let mockSmsStatus = 202;
mock.module(new URL("../dist/modules/sign-in-sms/digital-sms.js", import.meta.url), {
  exports: {
    ...digitalSms,
    submitDigitalSms: (config, recipient, code) => digitalSms.submitDigitalSms(config, recipient, code, async (url, init) => {
      mockSmsRequests.push({ url, ...init });
      return new Response(mockSmsStatus === 204 ? null : "fixture response", { status: mockSmsStatus });
    }),
  },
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
const emailService = await import("../dist/services/email.service.js");
const sentMail = [];
let recoveryNoticeFailed = false;
mock.module(new URL("../dist/services/email.service.js", import.meta.url), {
  exports: { ...emailService, sendEmail: async (message) => {
    if (recoveryNoticeFailed && message.subject.startsWith("Two-factor authentication has been enabled")) {
      throw new emailService.EmailDeliveryError("failed");
    }
    sentMail.push(message);
  } },
});
const { redis, connectRedis, disconnectRedis } = await import("../dist/database/redis.js");
const { default: app } = await import("../dist/app.js");
const { issueOnboardingCredential } = await import("../dist/modules/onboarding/onboarding-credential.js");
const { startProfileTokenSession } = await import("../dist/modules/onboarding/profile-refresh-token.js");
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
      ...(options.userAgent && { "User-Agent": options.userAgent }),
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

test("enrollment binds both grants, sends one notice, and issues single-use recovery codes", async () => {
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
  const confirmed = results.find((result) => result.status === 200);
  const confirmation = confirmed.data;
  assert.equal(confirmation.state, "enrolled");
  assert.equal(confirmation.recoveryCodes.length, 8);
  assert.equal(new Set(confirmation.recoveryCodes).size, 8);
  assert.ok(confirmation.recoveryCodes.every((code) => /^[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){2}$/.test(code)));
  assert.match(confirmed.headers.getSetCookie()[0], /Expires=Thu, 01 Jan 1970/);
  const enrolled = await prisma.signupTotpEnrollment.findUniqueOrThrow({ where: { accountEmail: owner.email } });
  assert.equal(enrolled.id, enrollmentId);
  assert.equal(enrolled.lastAcceptedStep, await matchedTotpStep(manualKey, code, before));
  assert.ok(!Buffer.from(enrolled.secretEnvelope).includes(Buffer.from(manualKey)));
  assert.deepEqual(enrolled.recoveryCodeHashes, confirmation.recoveryCodes.map((code) =>
    createHash("sha256").update(`hrms-recovery:${enrollmentId}:${code}`).digest("hex")));
  assert.deepEqual((await request("/status", owner)).data, { state: "enrolled" });
  assert.equal((await setup(owner, "restart")).code, "TOTP_ALREADY_ENROLLED");
  await checkRecoveryNotice(owner, other, confirmed);
  await checkRecoverySignIn(owner, confirmation.recoveryCodes, enrolled);
  await resetPassword(owner);
  assert.equal((await request("/status", owner, grant)).code, "ONBOARDING_SESSION_REQUIRED");
  assert.equal((await prisma.signupTotpEnrollment.findUniqueOrThrow({ where: { accountEmail: owner.email } })).id, enrollmentId);
});

async function checkRecoveryNotice(owner, other, confirmed) {
  const receipt = confirmed.headers.getSetCookie().find((entry) => entry.startsWith("hrms_totp_recovery_notice="));
  assert.match(receipt, /HttpOnly/i);
  const recipientMail = () => sentMail.filter(({ to }) => to === owner.email);
  assert.equal(recipientMail().length, 0);

  const path = "/recovery-codes/complete";
  const receiptCookie = receipt.split(";", 1)[0];
  assert.equal((await request(path, owner, undefined, {})).status, 410);
  assert.equal((await request(path, other, receiptCookie, {})).status, 410);
  assert.equal((await request(path, owner, receiptCookie, { email: "other@example.com" })).status, 422);

  recoveryNoticeFailed = true;
  try {
    assert.equal((await request(path, owner, receiptCookie, {})).code, "TOTP_RECOVERY_NOTICE_FAILED");
  } finally {
    recoveryNoticeFailed = false;
  }
  const complete = () => request(path, owner, receiptCookie, {}, { userAgent: "Mozilla/5.0 (Macintosh) Chrome/143.0" });
  const responses = await Promise.all([complete(), complete()]);
  assert.ok(responses.some(({ status }) => status === 200));
  assert.ok(responses.every(({ status }) => status === 200 || status === 409));
  assert.equal((await complete()).status, 200);
  assert.equal(recipientMail().length, 1);
  const [mail] = recipientMail();
  assert.match(mail.subject, /^Two-factor authentication has been enabled/);
  assert.match(mail.text, /Authentication method: Authenticator app/);
  assert.match(mail.text, /Enabled On: .+ IST/);
  assert.match(mail.text, /Device: Chrome on macOS/);
  assert.match(mail.html, /cid:hrms-cloud-logo/);
  assert.match(mail.html, /forgot-password[^>]*>Secure your account</);
  for (const recoveryCode of confirmed.data.recoveryCodes) {
    assert.ok(!mail.text.includes(recoveryCode) && !mail.html.includes(recoveryCode));
  }
}

async function checkRecoverySignIn(owner, recoveryCodes, enrolled) {
  const signInUrl = base.replace("/onboarding/totp", "/sign-in");
  const headers = { Origin: origin, "Content-Type": "application/json" };
  async function pendingCookie() {
    const response = await fetch(signInUrl, {
      method: "POST", headers, body: JSON.stringify({ email: owner.email, password }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).data, { next: "verify-authenticator" });
    return response.headers.getSetCookie().find((cookie) => cookie.startsWith("hrms_sign_in_totp=")).split(";", 1)[0];
  }
  const redeem = (code, cookie, requestOrigin = origin) => fetch(`${signInUrl}/totp/recovery-code`, {
    method: "POST",
    headers: { ...headers, Origin: requestOrigin, ...(cookie && { Cookie: cookie }) },
    body: JSON.stringify({ code }),
  });

  const [code, unused] = recoveryCodes;
  const first = await pendingCookie();
  const second = await pendingCookie();
  assert.equal((await redeem(code)).status, 401);
  assert.equal((await redeem(code, first, "http://example.com")).status, 403);
  const wrong = Array.from({ length: 9 }, (_, digit) => Array(3).fill(String(digit).repeat(4)).join("-"))
    .find((candidate) => !recoveryCodes.includes(candidate));
  const rejected = await redeem(wrong, first);
  assert.equal(rejected.status, 422);
  assert.equal((await rejected.json()).code, "SIGN_IN_RECOVERY_CODE_INVALID");

  const responses = await Promise.all([redeem(code.toLowerCase().replaceAll("-", ""), first), redeem(code, second)]);
  assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 422]);
  const index = responses.findIndex(({ status }) => status === 200);
  const session = responses[index].headers.getSetCookie().find((cookie) => cookie.startsWith("hrms_workspace_onboarding="));
  assert.ok(session);
  const profile = await fetch(base.replace(/\/totp$/, "/profile"), { headers: { Cookie: session.split(";", 1)[0] } });
  assert.equal((await profile.json()).data.email, owner.email);
  assert.equal((await redeem(unused, [first, second][index])).status, 401);
  const factor = await prisma.signupTotpEnrollment.findUniqueOrThrow({ where: { id: enrolled.id } });
  assert.deepEqual(factor.recoveryCodeHashes, enrolled.recoveryCodeHashes.slice(1));
  assert.equal(factor.lastAcceptedStep, enrolled.lastAcceptedStep);
}

test("password sign-in waits for the authenticator and consumes each code and challenge once", async () => {
  const owner = await account();
  await prisma.signupPassword.update({ where: { email: owner.email }, data: { phoneNumber: "+919876544829" } });
  const enrollmentId = randomUUID();
  const secret = newTotpSecret();
  const encrypted = encryptTotpSecret(secret, { accountEmail: owner.email, enrollmentId, purpose: "confirmed" });
  await prisma.signupTotpEnrollment.create({ data: {
    id: enrollmentId, accountEmail: owner.email, secretEnvelope: encrypted.envelope,
    encryptionKeyId: encrypted.keyId, lastAcceptedStep: 0n,
  } });

  const signInUrl = base.replace("/onboarding/totp", "/sign-in");
  const headers = { Origin: origin, "Content-Type": "application/json" };
  const signIn = () => fetch(signInUrl, {
    method: "POST", headers, body: JSON.stringify({ email: owner.email, password, continue: "authenticator" }),
  });
  const verify = (cookie, code, requestOrigin = origin) => fetch(`${signInUrl}/totp`, {
    method: "POST", headers: { ...headers, Origin: requestOrigin, ...(cookie && { Cookie: cookie }) },
    body: JSON.stringify({ code }),
  });
  const pendingCookie = async () => {
    const response = await signIn();
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).data, { next: "verify-authenticator" });
    const cookies = response.headers.getSetCookie();
    assert.equal(cookies.length, 2);
    assert.ok(cookies.some((cookie) => cookie.startsWith("hrms_workspace_onboarding=;")));
    const pending = cookies.find((cookie) => cookie.startsWith("hrms_sign_in_totp="));
    assert.match(pending, /^hrms_sign_in_totp=.*Path=\/api\/v1\/sign-in\/totp;.*HttpOnly;/);
    return pending.split(";")[0];
  };

  const pending = await pendingCookie();
  const challengeStatus = () => fetch(`${signInUrl}/totp`, { headers: { Cookie: pending } });
  assert.equal((await challengeStatus()).status, 200);
  const smsStatus = `${signInUrl}/totp/sms`;
  assert.equal((await fetch(smsStatus)).status, 401);
  const smsDetails = await fetch(smsStatus, { headers: { Cookie: pending } });
  assert.equal(smsDetails.status, 200);
  assert.equal(smsDetails.headers.get("cache-control"), "no-store");
  assert.equal((await smsDetails.json()).data.maskedPhone, "•••••• 4829");
  const profileUrl = base.replace(/\/totp$/, "/profile");
  assert.equal((await fetch(profileUrl, { headers: { Cookie: pending } })).status, 401);
  assert.deepEqual((await request("/status", owner)).data, { state: "enrolled" });
  const timestamp = Date.now();
  const code = await codeFor(secret, Math.floor(timestamp / 1000));
  let wrong = "000000";
  while (await matchedTotpStep(secret, wrong, timestamp)) wrong = String(Number(wrong) + 1).padStart(6, "0");
  assert.equal((await verify(undefined, code)).status, 401);
  assert.equal((await verify(pending, code, "http://example.com")).status, 403);
  assert.equal((await verify(pending, wrong)).status, 422);

  const results = await Promise.all([verify(pending, code), verify(pending, code)]);
  const success = results.find((response) => response.status === 200);
  assert.equal(results.filter((response) => response.status === 200).length, 1);
  assert.match(success.headers.get("cache-control"), /no-store/);
  const { next, accessToken, refreshToken, tokenType, expiresIn } = (await success.json()).data;
  assert.equal(next, "authenticator");
  assert.match(accessToken, /^[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.equal(tokenType, "Bearer");
  assert.equal(expiresIn, 3600);
  assert.match(refreshToken, /^[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.match(success.headers.getSetCookie().find((cookie) => cookie.startsWith("hrms_profile_access=")), /Max-Age=3600.*HttpOnly/);
  assert.match(success.headers.getSetCookie().find((cookie) => cookie.startsWith("hrms_profile_refresh=")), /Expires=.*HttpOnly/);
  const claims = JSON.parse(Buffer.from(accessToken.split(".")[1], "base64url"));
  assert.equal(claims.exp - claims.iat, 3600);
  const bearerProfile = () => fetch(profileUrl, { headers: { Authorization: `Bearer ${accessToken}` } });
  const tokenProfile = await bearerProfile();
  assert.equal(tokenProfile.status, 200);
  assert.equal((await tokenProfile.json()).data.email, owner.email);
  const refreshUrl = signInUrl.replace(/\/sign-in$/, "/auth/refresh");
  const refresh = (token) => fetch(refreshUrl, {
    method: "POST", headers, body: JSON.stringify({ refreshToken: token }),
  });
  assert.equal((await refresh(accessToken)).status, 401);
  assert.equal((await fetch(profileUrl, { headers: { Authorization: `Bearer ${refreshToken}` } })).status, 401);
  const refreshed = await refresh(refreshToken);
  assert.equal(refreshed.status, 200);
  assert.match(refreshed.headers.get("cache-control"), /no-store/);
  const rotated = (await refreshed.json()).data;
  assert.notEqual(rotated.accessToken, accessToken);
  assert.notEqual(rotated.refreshToken, refreshToken);
  assert.equal(rotated.expiresIn, 3600);
  assert.equal((await fetch(profileUrl, { headers: { Authorization: `Bearer ${rotated.accessToken}` } })).status, 200);
  assert.equal((await refresh(refreshToken)).status, 401);
  assert.equal((await refresh(rotated.refreshToken)).status, 401);
  const signedInCookie = success.headers.getSetCookie().find((cookie) => cookie.startsWith("hrms_workspace_onboarding="));
  assert.ok(signedInCookie);
  const signedInSession = signedInCookie.split(";")[0];
  const [header, payload, signature] = accessToken.split(".");
  const modifiedToken = `${header}.${payload}.${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
  assert.equal((await fetch(profileUrl, {
    headers: { Cookie: signedInSession, Authorization: `Bearer ${modifiedToken}` },
  })).status, 401);
  const profile = await fetch(profileUrl, { headers: { Cookie: signedInSession } });
  assert.equal(profile.headers.get("cache-control"), "no-store");
  assert.deepEqual((await profile.json()).data, {
    firstName: null, lastName: null, email: owner.email,
    organization: { name: "TOTP test", industry: null, country: null, timeZone: null, currency: null },
  });
  const logoutUrl = base.replace(/\/totp$/, "/logout");
  const logout = (requestOrigin) => fetch(logoutUrl, {
    method: "POST", headers: { Origin: requestOrigin, Cookie: signedInSession },
  });
  assert.equal((await logout("http://example.com")).status, 403);
  assert.equal((await fetch(profileUrl, { headers: { Cookie: signedInSession } })).status, 200);
  const signedOut = await logout(origin);
  assert.equal(signedOut.status, 200);
  assert.match(signedOut.headers.getSetCookie()[0], /Expires=Thu, 01 Jan 1970/);
  assert.equal((await fetch(profileUrl, { headers: { Cookie: signedInSession } })).status, 401);
  assert.equal((await bearerProfile()).status, 401);
  assert.equal((await logout(origin)).status, 200);
  assert.equal((await challengeStatus()).status, 401);
  assert.equal((await verify(await pendingCookie(), code)).status, 422);

  const expired = await pendingCookie();
  const digest = createHash("sha256").update(expired.split("=")[1]).digest("hex");
  await redis.del(`${process.env.REDIS_KEY_PREFIX}session:sign-in-totp:${digest}`);
  assert.equal((await verify(expired, code)).status, 401);
});

test("browser refresh works after onboarding expires and logout revokes the refreshed session", async () => {
  const owner = await account({ expired: true });
  const enrollmentId = randomUUID();
  const encrypted = encryptTotpSecret(newTotpSecret(), { accountEmail: owner.email, enrollmentId, purpose: "confirmed" });
  await prisma.signupTotpEnrollment.create({ data: {
    id: enrollmentId, accountEmail: owner.email, secretEnvelope: encrypted.envelope,
    encryptionKeyId: encrypted.keyId, lastAcceptedStep: 0n,
  } });
  const { onboardingTokenHash } = await prisma.signupPassword.findUniqueOrThrow({ where: { email: owner.email } });
  const { tokens } = await startProfileTokenSession(onboardingTokenHash);
  const refreshUrl = base.replace("/onboarding/totp", "/auth/refresh");
  const profileUrl = base.replace(/\/totp$/, "/profile");
  const expiredAccessCookies = `hrms_profile_refresh=${tokens.refreshToken}`;
  const refresh = (cookie, requestOrigin = origin) => fetch(refreshUrl, {
    method: "POST", headers: { Origin: requestOrigin, "Content-Type": "application/json", Cookie: cookie }, body: "{}",
  });

  assert.equal((await fetch(profileUrl, { headers: { Cookie: expiredAccessCookies } })).status, 401);
  assert.equal((await fetch(profileUrl, { headers: { Cookie: owner.cookie } })).status, 401);
  assert.equal((await refresh(expiredAccessCookies, "http://example.com")).status, 403);
  const refreshed = await refresh(expiredAccessCookies);
  assert.equal(refreshed.status, 200);
  assert.equal((await refreshed.json()).data, null);
  const cookies = refreshed.headers.getSetCookie().map((cookie) => cookie.split(";", 1)[0]);
  const profile = await fetch(profileUrl, { headers: { Cookie: cookies.join("; ") } });
  assert.equal(profile.status, 200);
  assert.equal((await profile.json()).data.email, owner.email);

  const refreshCookie = cookies.find((cookie) => cookie.startsWith("hrms_profile_refresh="));
  const logout = await fetch(base.replace(/\/totp$/, "/logout"), {
    method: "POST", headers: { Origin: origin, Cookie: refreshCookie },
  });
  assert.equal(logout.status, 200);
  assert.equal((await refresh(refreshCookie)).status, 401);
  assert.equal((await fetch(profileUrl, { headers: { Cookie: cookies.join("; ") } })).status, 401);
});

test("email sign-in sends to the pending account and only the newest code can finish sign-in", async () => {
  const owner = await account();
  const enrollmentId = randomUUID();
  const secret = newTotpSecret();
  const encrypted = encryptTotpSecret(secret, { accountEmail: owner.email, enrollmentId, purpose: "confirmed" });
  await prisma.signupTotpEnrollment.create({ data: {
    id: enrollmentId, accountEmail: owner.email, secretEnvelope: encrypted.envelope,
    encryptionKeyId: encrypted.keyId, lastAcceptedStep: 0n,
  } });
  const signInUrl = base.replace("/onboarding/totp", "/sign-in");
  const headers = { Origin: origin, "Content-Type": "application/json" };
  const signIn = await fetch(signInUrl, {
    method: "POST", headers, body: JSON.stringify({ email: owner.email, password }),
  });
  const pending = signIn.headers.getSetCookie().find((cookie) => cookie.startsWith("hrms_sign_in_totp=")).split(";")[0];
  const emailRequest = (path, body, cookie = pending, requestOrigin = origin) => fetch(`${signInUrl}/totp/email/${path}`, {
    method: "POST", headers: {
      ...headers,
      Origin: requestOrigin,
      "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130.0.0.0 Safari/537.36",
      ...(cookie && { Cookie: cookie }),
    },
    body: JSON.stringify(body),
  });
  const recipientMail = () => sentMail.filter(({ to }) => to === owner.email);
  assert.equal((await emailRequest("send", { resend: false }, "")).status, 401);
  assert.equal((await emailRequest("send", { resend: false }, pending, "http://example.com")).status, 403);
  assert.equal(recipientMail().length, 0);

  const sends = await Promise.all([emailRequest("send", { resend: false }), emailRequest("send", { resend: false })]);
  for (const response of sends) {
    const { data } = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.maskedEmail, "t••••@example.com");
    assert.equal(response.headers.getSetCookie().length, 0);
  }
  assert.equal(recipientMail().length, 1);
  const [message] = recipientMail();
  const firstCode = message.text.match(/\b[0-9]{6}\b/)[0];
  assert.equal(message.subject, "Your sign-in verification code | HRMS Cloud");
  assert.match(message.html, /<h1[^>]*>Your sign-in verification code<\/h1>/);
  assert.match(message.html, new RegExp(`>${firstCode}</p>`));
  assert.match(message.html, /This code expires at \d{1,2}:\d{2} [AP]M IST/);
  assert.match(message.text, /Device: Chrome on macOS/);
  assert.match(message.text, /Approximate location: Unavailable/);
  assert.ok(message.html.includes(`${origin}/forgot-password`));
  assert.equal(message.inlineImages[0].cid, "hrms-cloud-logo");
  assert.equal((await emailRequest("send", { resend: true })).status, 200);
  assert.equal(recipientMail().length, 1);

  const tokenDigest = createHash("sha256").update(pending.split("=")[1]).digest("hex");
  const redisKey = `${process.env.REDIS_KEY_PREFIX}session:sign-in-totp:${tokenDigest}`;
  const initialState = JSON.parse(await redis.get(redisKey));
  assert.ok(!JSON.stringify(initialState).includes(`"${firstCode}"`));
  initialState.emailCode.resendAt = 0;
  await redis.set(redisKey, JSON.stringify(initialState), { KEEPTTL: true });
  assert.equal((await emailRequest("send", { resend: true })).status, 200);
  assert.equal(recipientMail().length, 2);

  const currentCode = recipientMail()[1].text.match(/\b[0-9]{6}\b/)[0];
  const invalid = firstCode === currentCode ? String((Number(currentCode) + 1) % 1_000_000).padStart(6, "0") : firstCode;
  assert.equal((await emailRequest("verify", { code: invalid })).status, 422);
  const verification = await Promise.all([
    emailRequest("verify", { code: currentCode }),
    emailRequest("verify", { code: currentCode }),
  ]);
  assert.deepEqual(verification.map((response) => response.status).sort(), [200, 401]);
  assert.ok(verification.find((response) => response.status === 200).headers.getSetCookie()
    .some((cookie) => cookie.startsWith("hrms_workspace_onboarding=")));
  assert.equal((await emailRequest("verify", { code: currentCode })).status, 401);
  assert.equal((await emailRequest("send", { resend: false })).status, 401);
});

async function smsFixture(phoneNumber) {
  const owner = await account();
  const enrollmentId = randomUUID();
  const secret = newTotpSecret();
  const encrypted = encryptTotpSecret(secret, { accountEmail: owner.email, enrollmentId, purpose: "confirmed" });
  await prisma.signupPassword.update({ where: { email: owner.email }, data: { phoneNumber } });
  await prisma.signupTotpEnrollment.create({ data: {
    id: enrollmentId, accountEmail: owner.email, secretEnvelope: encrypted.envelope,
    encryptionKeyId: encrypted.keyId, lastAcceptedStep: 0n,
  } });
  const signInUrl = base.replace("/onboarding/totp", "/sign-in");
  const headers = { Origin: origin, "Content-Type": "application/json" };
  const signIn = await fetch(signInUrl, {
    method: "POST", headers, body: JSON.stringify({ email: owner.email, password }),
  });
  assert.equal(signIn.status, 200);
  const cookie = signIn.headers.getSetCookie().find((value) => value.startsWith("hrms_sign_in_totp=")).split(";")[0];
  const key = `${process.env.REDIS_KEY_PREFIX}session:sign-in-totp:${createHash("sha256").update(cookie.split("=")[1]).digest("hex")}`;
  const call = (path, body, challengeCookie = cookie) => fetch(`${signInUrl}/totp/sms${path}`, {
    headers: { ...headers, ...(challengeCookie && { Cookie: challengeCookie }) },
    ...(body && { method: "POST", body: JSON.stringify(body) }),
  });
  return { key, call };
}

async function updateSmsFixture(key, update) {
  const record = JSON.parse(await redis.get(key));
  update(record.sms);
  await redis.set(key, JSON.stringify(record), { KEEPTTL: true });
}

function smsFrom(request) {
  const payload = JSON.parse(request.body);
  const code = payload.message.match(/\b[0-9]{6}\b/)[0];
  return { payload, code };
}

test("Digital SMS treats unverified responses as submission, uncertainty or failure without retries", async () => {
  const config = digitalSms.digitalSmsConfiguration();
  assert.ok(config);
  for (const [response, outcome] of [
    [new Response("opaque", { status: 202 }), "submitted"],
    [new Response("   ", { status: 200 }), "uncertain"],
    [new Response(null, { status: 204 }), "uncertain"],
    [new Response('{"unknown":"fixture"}', { status: 400 }), "failed"],
    [new Response("unknown", { status: 503 }), "uncertain"],
  ]) {
    let requests = 0;
    const result = await digitalSms.submitDigitalSms(config, "919876544829", "012345", async (_url, init) => {
      requests++;
      assert.equal(init.redirect, "error");
      assert.equal(init.signal.aborted, false);
      return response;
    });
    assert.equal(requests, 1);
    assert.equal(result, outcome);
  }
  let requests = 0;
  assert.equal(await digitalSms.submitDigitalSms(config, "919876544829", "012345", async () => {
    requests++;
    throw new Error("simulated timeout");
  }), "uncertain");
  assert.equal(requests, 1);
});

test("Digital SMS preserves the approved MyAttendance text and substitutes a leading-zero OTP", async () => {
  const config = digitalSms.digitalSmsConfiguration();
  assert.ok(config);
  const result = await digitalSms.submitDigitalSms(config, "919876544829", "012345", async (_url, init) => {
    const { message } = JSON.parse(init.body);
    assert.equal(message, "Dear user, your One Time Password (OTP) for login to MyAttendance (by MAISON) is 012345. Please do not share this OTP with anyone. It is valid for 10 minutes.");
    return new Response("fixture response", { status: 202 });
  });
  assert.equal(result, "submitted");

  env.SMS_DLT_TEMPLATE = dltFixture.replace("MyAttendance", "HRMS Cloud");
  try {
    const altered = digitalSms.validateDigitalSmsSettings();
    assert.equal(altered.success, false);
    assert.ok(altered.error.issues.some(({ path }) => path[0] === "SMS_DLT_TEMPLATE"));
    assert.equal(digitalSms.digitalSmsConfiguration(), null);
  } finally {
    env.SMS_DLT_TEMPLATE = dltFixture;
  }
});

test("SMS uses the saved Indian number, stays disabled by default and rotates codes atomically", async () => {
  const { key, call } = await smsFixture("+919876544829");
  const start = mockSmsRequests.length;
  env.SMS_LIVE_ENABLED = "false";
  try {
    const status = await call("");
    assert.deepEqual((await status.json()).data, {
      maskedPhone: "•••••• 4829", enabled: false, delivery: "idle", resendAfterSeconds: 0, canVerify: false, canResend: false,
    });
    assert.equal((await call("/send", { resend: false })).status, 503);
    assert.equal(mockSmsRequests.length, start);
  } finally {
    env.SMS_LIVE_ENABLED = "true";
  }
  assert.equal((await call("/send", { resend: false }, "")).status, 401);
  assert.equal((await call("/send", { resend: false, recipient: "919999999999" })).status, 422);
  assert.equal(mockSmsRequests.length, start);

  const sends = await Promise.all([call("/send", { resend: false }), call("/send", { resend: false })]);
  assert.ok(sends.every((response) => response.status === 200));
  assert.equal(mockSmsRequests.length, start + 1);
  const request = mockSmsRequests[start];
  const { payload, code } = smsFrom(request);
  assert.equal(request.url, digitalSmsUrl);
  assert.equal(request.method, "POST");
  assert.deepEqual(request.headers, { "Content-Type": "application/json", Accept: "application/json", Authorization: "Bearer fixture|token" });
  assert.deepEqual(payload, {
    recipient: "919876544829", sender_id: "MTINPL", entity_id: "1000000000000000000",
    type: "transactional", dlt_template_id: "2000000000000000000", message: dltFixture.replace("{#var#}", code),
  });
  const status = await (await call("")).json();
  assert.equal(status.data.delivery, "submitted");
  assert.equal(status.data.maskedPhone, "•••••• 4829");
  assert.equal(status.data.canVerify, true);
  assert.ok(!JSON.stringify(status).includes(payload.recipient));
  assert.ok(!JSON.stringify(status).includes(`"${code}"`));
  const stored = await redis.get(key);
  assert.ok(!stored.includes(`"${code}"`));
  assert.ok(!stored.includes(payload.recipient));
  const active = JSON.parse(stored).sms.active;
  assert.match(active.digest, /^[a-f0-9]{64}$/);
  assert.ok(active.expiresAt - Date.now() <= await redis.pTTL(key) + 100);

  await call("/send", { resend: true });
  assert.equal(mockSmsRequests.length, start + 1);
  await updateSmsFixture(key, (sms) => { sms.resendAt = 0; });
  const replacement = await call("/send", { resend: true });
  assert.equal((await replacement.json()).data.delivery, "submitted");
  const replacementCode = smsFrom(mockSmsRequests[start + 1]).code;
  assert.notEqual(replacementCode, code);
  assert.equal((await call("/verify", { code })).status, 422);
  const results = await Promise.all([call("/verify", { code: replacementCode }), call("/verify", { code: replacementCode })]);
  assert.deepEqual(results.map((response) => response.status).sort(), [200, 401]);
  const success = results.find((response) => response.status === 200);
  assert.ok(success.headers.getSetCookie().some((cookie) => cookie.startsWith("hrms_workspace_onboarding=")));
  assert.equal((await call("/verify", { code: replacementCode })).status, 401);
});

test("SMS rejects unsupported destinations and enforces resend, expiry, and attempt limits", async () => {
  const start = mockSmsRequests.length;
  const unsupported = await smsFixture("+447700900123");
  assert.equal((await unsupported.call("/send", { resend: false })).status, 422);
  assert.equal(mockSmsRequests.length, start);

  const { key, call } = await smsFixture("+919876544830");
  assert.equal((await call("/send", { resend: false })).status, 200);
  const initial = smsFrom(mockSmsRequests[start]).code;
  await updateSmsFixture(key, (sms) => { sms.resendAt = 0; });
  mockSmsStatus = 204;
  try {
    const uncertain = await call("/send", { resend: true });
    assert.equal((await uncertain.json()).data.delivery, "uncertain");
    assert.equal((await call("/verify", { code: smsFrom(mockSmsRequests[start + 1]).code })).status, 422);
    assert.equal(JSON.parse(await redis.get(key)).sms.active.digest.length, 64);
  } finally {
    mockSmsStatus = 202;
  }

  await updateSmsFixture(key, (sms) => { sms.resendAt = 0; });
  await call("/send", { resend: true });
  await updateSmsFixture(key, (sms) => { sms.resendAt = 0; });
  const exhausted = await call("/send", { resend: true });
  assert.equal((await exhausted.json()).data.canResend, false);
  assert.equal(mockSmsRequests.length, start + 3);
  for (let attempt = 0; attempt < 4; attempt++) {
    assert.equal((await call("/verify", { code: initial })).status, attempt === 3 ? 429 : 422);
  }
  assert.equal((await call("/verify", { code: smsFrom(mockSmsRequests[start + 2]).code })).status, 429);

  const expired = await smsFixture("+919876544831");
  await expired.call("/send", { resend: false });
  const expiredCode = smsFrom(mockSmsRequests.at(-1)).code;
  await updateSmsFixture(expired.key, (sms) => { sms.active.expiresAt = 1; });
  assert.equal((await expired.call("/verify", { code: expiredCode })).status, 422);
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
  const workspaceCookie = cookies.find((cookie) => cookie.startsWith("hrms_workspace_onboarding="));
  const replacement = { ...owner, cookie: workspaceCookie.split(";")[0] };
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
