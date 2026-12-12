import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { mock, test } from "node:test";
import { hash as hashPassword, verify } from "argon2";
import "dotenv/config";

const database = new URL(process.env.DATABASE_URL);
assert.equal(process.env.NODE_ENV, "development");
assert.equal(database.host, "127.0.0.1:33317", "Run against disposable MariaDB");
assert.equal(database.pathname, "/hrms_saas_organization");
process.env.LOG_LEVEL = "silent";
assert.equal(new URL(process.env.REDIS_URL).href, "redis://127.0.0.1:36379");
const redisPrefix = `hrms:test:auth:${randomUUID()}:`;
process.env.REDIS_KEY_PREFIX = redisPrefix;

const messages = [];
let deliver = async () => {};
class EmailDeliveryError extends Error {
  constructor(outcome) {
    super("Test delivery error");
    this.outcome = outcome;
  }
}
mock.module(new URL("../dist/services/email.service.js", import.meta.url), {
  exports: {
    EmailDeliveryError,
    sendEmail: async (message) => {
      await deliver();
      messages.push(message);
    },
  },
});

const { prisma } = await import("../dist/database/prisma.js");
const { startEmailVerification, resendEmailVerification, confirmEmailVerification } = await import("../dist/modules/email-verification/email-verification.service.js");
const { consumeRegistrationCredential } = await import("../dist/modules/email-verification/registration-credential.js");
const { issueSignupDetailsCredential } = await import("../dist/modules/signup/signup-details-credential.js");
const { verifySignUpTurnstile } = await import("../dist/modules/turnstile/turnstile.service.js");
const { default: app } = await import("../dist/app.js");
const { safeRequestPath } = await import("../dist/utils/request-log.js");
const { connectRedis, disconnectRedis, redis } = await import("../dist/database/redis.js");
await connectRedis();

const keys = [];
const testTokens = [];
const hash = (value) => createHash("sha256").update(value).digest("hex");
const withCode = (errorCode) => (error) => error.feedback?.code === errorCode;
const sentCode = () => messages.at(-1).text.match(/^\d{6}$/m)?.[0];
const wrongCode = (code) => code === "111111" ? "222222" : "111111";

function newEmail() {
  const email = `otp-test-${randomUUID()}@example.com`;
  keys.push(hash(email));
  return email;
}

function newToken() {
  const token = `fixture-${randomUUID()}`;
  testTokens.push(hash(token));
  return token;
}

async function liftCooldown(email) {
  await prisma.emailVerificationRecipient.update({ where: { key: hash(email.toLowerCase()) }, data: { nextSendAt: new Date(0) } });
}

async function cleanup() {
  // The integration suite cleans up only the randomly named rows it created.
  await prisma.$transaction([
    prisma.emailVerificationChallenge.deleteMany({ where: { recipientKey: { in: keys } } }),
    prisma.emailVerificationRecipient.deleteMany({ where: { key: { in: keys } } }),
    prisma.signupTurnstileRedemption.deleteMany({ where: { digest: { in: testTokens } } }),
  ]);
  await prisma.$disconnect();
}

await test("rejects invalid and duplicate Turnstile submissions before OTP delivery", async () => {
  const token = newToken();
  const realFetch = globalThis.fetch;
  let siteverifyCalls = 0;
  const fixture = mock.method(globalThis, "fetch", async (input, options) => {
    if (String(input) !== "https://challenges.cloudflare.com/turnstile/v0/siteverify") return realFetch(input, options);
    siteverifyCalls++;
    return Response.json({ success: false, "error-codes": ["invalid-input-response"] });
  });
  try {
    await assert.rejects(verifySignUpTurnstile(token), withCode("TURNSTILE_REJECTED"));
    await assert.rejects(verifySignUpTurnstile(token), withCode("TURNSTILE_DUPLICATE"));
    assert.equal(siteverifyCalls, 1);
    assert.equal(messages.length, 0);
  } finally {
    fixture.mock.restore();
  }
});

await test("distinguishes expired Turnstile responses and enforces the signup action and hostname", async () => {
  const hostname = new URL(process.env.FRONTEND_URL).hostname;
  const success = { success: true, hostname, action: "sign_up" };
  const responses = [
    { success: false, "error-codes": ["timeout-or-duplicate"] },
    { success: false, "error-codes": ["invalid-input-secret"] },
    { ...success, hostname: "wrong.example" },
    { ...success, action: "sign_in" },
    success,
  ];
  const fixture = mock.method(globalThis, "fetch", async () => Response.json(responses.shift()));
  try {
    await assert.rejects(verifySignUpTurnstile(newToken()), withCode("TURNSTILE_EXPIRED_OR_USED"));
    await assert.rejects(verifySignUpTurnstile(newToken()), withCode("TURNSTILE_UNAVAILABLE"));
    await assert.rejects(verifySignUpTurnstile(newToken()), withCode("TURNSTILE_REJECTED"));
    await assert.rejects(verifySignUpTurnstile(newToken()), withCode("TURNSTILE_REJECTED"));
    await verifySignUpTurnstile(newToken());
    assert.equal(responses.length, 0);
  } finally {
    fixture.mock.restore();
  }
});

await test("blocks completed emails after Turnstile and lets unfinished signups restart", async () => {
  const completedEmail = newEmail();
  const unfinishedEmail = newEmail();
  const draftEmail = newEmail();
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/api/v1/signup`;
  const realFetch = globalThis.fetch;
  const invalidToken = newToken();
  const hostname = new URL(process.env.FRONTEND_URL).hostname;
  const siteverify = mock.method(globalThis, "fetch", async (url, options) => {
    if (String(url) !== "https://challenges.cloudflare.com/turnstile/v0/siteverify") return realFetch(url, options);
    return Response.json(options.body.get("response") === invalidToken
      ? { success: false, "error-codes": ["invalid-input-response"] }
      : { success: true, hostname, action: "sign_up" });
  });
  const post = (path, body, cookie) => fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie && { Cookie: cookie }) },
    body: JSON.stringify(body),
  });
  const start = (email, token = newToken()) => post("/email", { email, termsAccepted: true, token });
  const duplicateFeedback = {
    success: false,
    message: "An account with this email address already exists. Please sign in.",
    code: "EMAIL_ALREADY_EXISTS",
  };

  try {
    const completed = { email: completedEmail, passwordHash: "unchanged", firstName: "Alex", detailsCompletedAt: new Date() };
    await prisma.signupPassword.create({ data: completed });
    await assert.rejects(prisma.signupPassword.create({ data: { ...completed, email: completedEmail.toUpperCase() } }), { code: "P2002" });
    const before = messages.length;
    const invalid = await start(completedEmail, invalidToken);
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).code, "TURNSTILE_REJECTED");

    for (const spelling of [completedEmail, completedEmail.toUpperCase(), `  ${completedEmail.toUpperCase()}  `]) {
      const duplicate = await start(spelling);
      assert.equal(duplicate.status, 409);
      assert.deepEqual(await duplicate.json(), duplicateFeedback);
    }
    assert.equal(messages.length, before);
    assert.equal(await prisma.emailVerificationChallenge.count({ where: { recipientKey: hash(completedEmail) } }), 0);
    assert.equal(await prisma.emailVerificationRecipient.findUnique({ where: { key: hash(completedEmail) } }), null);
    assert.equal((await prisma.signupPassword.findUniqueOrThrow({ where: { email: completedEmail } })).passwordHash, completed.passwordHash);

    const fresh = await start(`  ${unfinishedEmail.toUpperCase()}  `);
    assert.equal(fresh.status, 201);
    const { data: pending } = await fresh.json();
    assert.equal(pending.email, unfinishedEmail);
    assert.equal(messages.at(-1).to, unfinishedEmail);
    const stillPending = await start(unfinishedEmail);
    assert.equal(stillPending.status, 429);
    assert.equal((await stillPending.json()).code, "EMAIL_SEND_COOLDOWN");

    await prisma.emailVerificationChallenge.update({ where: { id: pending.id }, data: { expiresAt: new Date(0), verificationStatus: "EXPIRED" } });
    await liftCooldown(unfinishedEmail);
    const restarted = await start(unfinishedEmail);
    assert.equal(restarted.status, 201);
    const { data: restartedChallenge } = await restarted.json();
    assert.notEqual(restartedChallenge.id, pending.id);
    await confirmEmailVerification(restartedChallenge.id, sentCode());
    await liftCooldown(unfinishedEmail);
    assert.equal((await start(unfinishedEmail)).status, 201);

    await prisma.signupPassword.create({ data: { email: draftEmail, passwordHash: "draft" } });
    const draft = await start(draftEmail);
    assert.equal(draft.status, 201);
    const { data: draftChallenge } = await draft.json();
    const { createdAt: acceptedAt } = await prisma.emailVerificationChallenge.findUniqueOrThrow({ where: { id: draftChallenge.id } });
    await liftCooldown(draftEmail);
    assert.equal((await post(`/email/${draftChallenge.id}/resend`, {})).status, 204);
    const { token } = await confirmEmailVerification(draftChallenge.id, sentCode());
    const password = `Test1!${randomUUID()}`;
    const body = { password, confirmation: password };
    assert.equal((await post("/password", body)).status, 401);
    const resumed = await post("/password", body, `hrms_signup_verification=${token}`);
    assert.equal(resumed.status, 204);
    const savedDraft = await prisma.signupPassword.findUniqueOrThrow({ where: { email: draftEmail } });
    assert.ok(await verify(savedDraft.passwordHash, password));
    assert.deepEqual(savedDraft.termsPrivacyAcceptedAt, acceptedAt);

    await liftCooldown(draftEmail);
    const restartedDraft = await start(draftEmail);
    assert.equal(restartedDraft.status, 201);
    const { data: spareChallenge } = await restartedDraft.json();
    const spare = await confirmEmailVerification(spareChallenge.id, sentCode());
    const [detailsCookie] = resumed.headers.getSetCookie().find((value) => value.startsWith("hrms_signup_details=")).split(";");
    const finished = await post("/personal-details", { firstName: "Alex", lastName: "Mower", phoneNumber: "+919876543210" }, detailsCookie);
    assert.equal(finished.status, 204);

    const blocked = await post("/password", body, `hrms_signup_verification=${spare.token}`);
    assert.equal(blocked.status, 409);
    assert.deepEqual(await blocked.json(), duplicateFeedback);
    const finishedDraft = await prisma.signupPassword.findUniqueOrThrow({ where: { email: draftEmail } });
    assert.equal(finishedDraft.passwordHash, savedDraft.passwordHash);
    assert.deepEqual(finishedDraft.termsPrivacyAcceptedAt, acceptedAt);
  } finally {
    siteverify.mock.restore();
    server.close();
    await prisma.signupPassword.deleteMany({ where: { email: { in: [completedEmail, draftEmail] } } });
  }
});

await test("stores a keyed digest, rejects wrong codes, and verifies an existing code in a fresh backend process", async () => {
  const { id } = await startEmailVerification(newEmail());
  const code = sentCode();
  assert.ok(code && /^\d{6}$/.test(code));
  const row = await prisma.emailVerificationChallenge.findUniqueOrThrow({ where: { id } });
  assert.ok(/^[a-f0-9]{64}$/.test(row.codeHash) && row.codeHash !== code);
  assert.equal(row.codeExpiresAt.getTime() - row.deliveredAt.getTime(), 600_000);
  await assert.rejects(confirmEmailVerification(id, wrongCode(code)), withCode("EMAIL_CODE_INVALID"));

  const child = spawn(process.execPath, ["--input-type=module", "-e", `
    import { prisma } from './dist/database/prisma.js';
    import { confirmEmailVerification } from './dist/modules/email-verification/email-verification.service.js';
    try {
      let input = '';
      for await (const chunk of process.stdin) input += chunk;
      const {id,code} = JSON.parse(input);
      await confirmEmailVerification(id,code);
    } catch (error) {
      console.error(error.feedback?.code ?? error.code ?? error.name);
      process.exitCode = 1;
    }
    finally { await prisma.$disconnect(); }
  `], { timeout: 30_000, stdio: ["pipe", "ignore", "pipe"] });
  let diagnostic = "";
  child.stderr.on("data", chunk => { diagnostic += chunk; });
  child.stdin.end(JSON.stringify({ id, code }));
  const [exitCode] = await once(child, "close");
  assert.equal(exitCode, 0, `separate backend process verification (${diagnostic.trim() || "no error code"})`);
  await assert.rejects(confirmEmailVerification(id, code), withCode("EMAIL_CHALLENGE_ENDED"));
});

await test("expires a code, preserves attempt limits across resends, and applies shared email quotas", async () => {
  const email = newEmail();
  const { id } = await startEmailVerification(email);
  const firstCode = sentCode();
  await assert.rejects(resendEmailVerification(id), withCode("EMAIL_SEND_COOLDOWN"));
  await assert.rejects(startEmailVerification(email.toUpperCase()), withCode("EMAIL_SEND_COOLDOWN"));
  await prisma.emailVerificationChallenge.update({ where: { id }, data: { codeExpiresAt: new Date(0) } });
  await assert.rejects(confirmEmailVerification(id, firstCode), withCode("EMAIL_CODE_EXPIRED"));
  await liftCooldown(email);
  await resendEmailVerification(id);
  const wrong = wrongCode(sentCode());
  await assert.rejects(confirmEmailVerification(id, wrong), withCode("EMAIL_CODE_INVALID"));
  await liftCooldown(email);
  await resendEmailVerification(id);
  const row = await prisma.emailVerificationChallenge.findUniqueOrThrow({ where: { id } });
  assert.equal(row.resendCount, 2);
  assert.equal(row.attemptsLeft, 4);
  await liftCooldown(email);
  await assert.rejects(startEmailVerification(email), withCode("EMAIL_SEND_LIMIT"));
  for (let attempt = 0; attempt < 3; attempt++) {
    await assert.rejects(confirmEmailVerification(id, wrongCode(sentCode())), withCode("EMAIL_CODE_INVALID"));
  }
  await assert.rejects(confirmEmailVerification(id, wrongCode(sentCode())), withCode("EMAIL_ATTEMPTS_EXHAUSTED"));
  await assert.rejects(confirmEmailVerification(id, sentCode()), withCode("EMAIL_CHALLENGE_ENDED"));
});

await test("refunds confirmed SMTP failures, retains an older code, and applies an honest retry delay", async () => {
  const email = newEmail();
  const { id } = await startEmailVerification(email);
  const previous = sentCode();
  await liftCooldown(email);
  deliver = async () => { throw new EmailDeliveryError("failed"); };
  try {
    await assert.rejects(resendEmailVerification(id), error => withCode("EMAIL_DELIVERY_FAILED")(error) && error.feedback.retryAfterSeconds === 10);
  } finally {
    deliver = async () => {};
  }
  const row = await prisma.emailVerificationRecipient.findUniqueOrThrow({ where: { key: hash(email) } });
  assert.equal(row.sendCount, 1);
  assert.equal(row.failureCount, 1);
  await confirmEmailVerification(id, previous);
});

await test("charges unconfirmed SMTP attempts and safely recovers an abandoned reservation", async () => {
  const email = newEmail();
  const key = hash(email);
  deliver = async () => { throw new EmailDeliveryError("unconfirmed"); };
  try {
    await assert.rejects(startEmailVerification(email), error => withCode("EMAIL_DELIVERY_UNCONFIRMED")(error) && error.feedback.retryAfterSeconds === 60);
  } finally {
    deliver = async () => {};
  }
  const first = await prisma.emailVerificationRecipient.findUniqueOrThrow({ where: { key } });
  assert.equal(first.sendCount, 1);
  assert.equal(first.pendingDeliveryId, null);

  const abandoned = await prisma.emailVerificationChallenge.create({ data: {
    recipientKey: key, email, expiresAt: new Date(Date.now() + 60_000), deliveryStatus: "SENDING",
  } });
  await prisma.emailVerificationRecipient.update({ where: { key }, data: {
    sendCount: 2, nextSendAt: new Date(0), pendingUntil: new Date(0),
    pendingDeliveryId: randomUUID(), pendingChallengeId: abandoned.id,
  } });
  await startEmailVerification(email);
  const row = await prisma.emailVerificationChallenge.findUniqueOrThrow({ where: { id: abandoned.id } });
  assert.equal(row.deliveryStatus, "UNCONFIRMED");
  assert.equal(row.codeHash, null);
  await liftCooldown(email);
  await assert.rejects(startEmailVerification(email), withCode("EMAIL_SEND_LIMIT"));
});

await test("serializes concurrent resend and verification, and invalidates the old code after accepted resend", async () => {
  const email = newEmail();
  const { id } = await startEmailVerification(email);
  const previous = sentCode();
  await liftCooldown(email);
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  deliver = async () => { entered.resolve(); await release.promise; };
  const sending = resendEmailVerification(id);
  try {
    await entered.promise;
    await assert.rejects(confirmEmailVerification(id, previous), withCode("EMAIL_SEND_IN_PROGRESS"));
    await assert.rejects(resendEmailVerification(id), withCode("EMAIL_SEND_IN_PROGRESS"));
  } finally {
    release.resolve();
    await sending;
    deliver = async () => {};
  }
  await assert.rejects(confirmEmailVerification(id, previous), withCode("EMAIL_CODE_INVALID"));
  const code = sentCode();
  const outcomes = await Promise.allSettled([confirmEmailVerification(id, code), confirmEmailVerification(id, code)]);
  assert.equal(outcomes.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(outcomes.filter(result => result.status === "rejected" && withCode("EMAIL_CHALLENGE_ENDED")(result.reason)).length, 1);
});

await test("HTTP verification issues a scoped HttpOnly credential and consumption cannot be replayed", async () => {
  const email = newEmail();
  const { id } = await startEmailVerification(email);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const base = `http://127.0.0.1:${server.address().port}/api/v1`;
    const throttled = await fetch(`${base}/signup/email/${id}/resend`, { method: "POST", headers: { Origin: process.env.FRONTEND_URL } });
    assert.equal(throttled.status, 429);
    assert.ok(Number(throttled.headers.get("Retry-After")) >= 1);
    assert.match(throttled.headers.get("Access-Control-Expose-Headers"), /Retry-After/i);
    assert.equal((await throttled.json()).code, "EMAIL_SEND_COOLDOWN");
    const response = await fetch(`${base}/signup/email/${id}/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: process.env.FRONTEND_URL },
      body: JSON.stringify({ code: sentCode() }),
    });
    assert.equal(response.status, 204);
    assert.ok(response.headers.get("X-Request-ID"));
    const cookie = response.headers.get("Set-Cookie") ?? "";
    assert.ok(cookie.includes("HttpOnly") && cookie.includes("SameSite=Lax") && cookie.includes("Path=/api/v1/signup"));
    const token = /^hrms_signup_verification=([^;]+)/.exec(cookie)?.[1];
    assert.ok(token);
    const { createdAt } = await prisma.emailVerificationChallenge.findUniqueOrThrow({ where: { id } });
    const registration = { email, termsPrivacyAcceptedAt: createdAt };
    await assert.rejects(prisma.$transaction(async tx => {
      assert.deepEqual(await consumeRegistrationCredential(tx, token), registration);
      throw new Error("fixture registration rolled back");
    }), /fixture registration rolled back/);
    assert.deepEqual(await prisma.$transaction(tx => consumeRegistrationCredential(tx, token)), registration);
    await assert.rejects(prisma.$transaction(tx => consumeRegistrationCredential(tx, token)), withCode("EMAIL_VERIFICATION_REQUIRED"));
    assert.equal((await fetch(`${base}/turnstile/verify`, { method: "POST" })).status, 404);
    assert.equal(safeRequestPath(`${base}/signup/email/${id}/verify?secret=hidden`), `${base}/signup/email/:challenge/verify`);
  } finally {
    server.close();
  }
});

await test("rejects an expired registration credential", async () => {
  const { id } = await startEmailVerification(newEmail());
  const { token } = await confirmEmailVerification(id, sentCode());
  await prisma.emailVerificationChallenge.update({ where: { id }, data: { registrationExpiresAt: new Date(0) } });
  await assert.rejects(prisma.$transaction(tx => consumeRegistrationCredential(tx, token)), withCode("EMAIL_VERIFICATION_REQUIRED"));
});

await test("completes signup and sends one welcome email to the verified address", async () => {
  const email = newEmail();
  const { id } = await startEmailVerification(email);
  const { createdAt: acceptedAt } = await prisma.emailVerificationChallenge.findUniqueOrThrow({ where: { id } });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/api/v1/signup`;
  const headers = { "Content-Type": "application/json", Origin: process.env.FRONTEND_URL };
  const password = `Test1!${randomUUID()}`;
  const save = (cookie, confirmation = password) => fetch(`${base}/password`, {
    method: "POST",
    headers: { ...headers, ...(cookie && { Cookie: cookie }) },
    body: JSON.stringify({ password, confirmation }),
  });
  const personalDetails = { firstName: " José & Alex ", lastName: "D’Souza", phoneNumber: "+919876543210" };
  const saveDetails = (cookie, body = personalDetails) => fetch(`${base}/personal-details`, {
    method: "POST",
    headers: { ...headers, ...(cookie && { Cookie: cookie }) },
    body: JSON.stringify(body),
  });
  const signIn = (address = email, secret = password) => fetch(`${base.replace(/\/signup$/, "")}/sign-in`, {
    method: "POST",
    headers,
    body: JSON.stringify({ email: address, password: secret }),
  });

  try {
    assert.equal((await save()).status, 401);
    assert.equal((await fetch(`${base}/password/status`)).status, 401);
    const verified = await fetch(`${base}/email/${id}/verify`, {
      method: "POST", headers, body: JSON.stringify({ code: sentCode() }),
    });
    assert.equal(verified.status, 204);
    const [cookie] = verified.headers.getSetCookie()[0].split(";");
    assert.equal((await fetch(`${base}/password/status`, { headers: { Cookie: cookie } })).status, 204);
    assert.equal((await save(cookie, `${password}!`)).status, 422);

    const results = await Promise.all([save(cookie), save(cookie)]);
    assert.deepEqual(results.map(({ status }) => status).sort(), [204, 401]);
    assert.equal((await fetch(`${base}/password/status`, { headers: { Cookie: cookie } })).status, 401);
    const cookies = results.find(({ status }) => status === 204).headers.getSetCookie();
    assert.ok(cookies.some((value) => value.startsWith("hrms_signup_verification=;")));
    const { passwordHash, termsPrivacyAcceptedAt } = await prisma.signupPassword.findUniqueOrThrow({ where: { email } });
    assert.match(passwordHash, /^\$argon2id\$/);
    assert.ok(await verify(passwordHash, password));
    assert.deepEqual(termsPrivacyAcceptedAt, acceptedAt);

    assert.equal((await saveDetails()).status, 401);
    assert.equal((await saveDetails(cookie)).status, 401);
    const detailsCookie = cookies.find((value) => value.startsWith("hrms_signup_details="));
    assert.match(detailsCookie, /HttpOnly/);
    const [detailsToken] = detailsCookie.split(";");
    assert.equal((await saveDetails(detailsToken, { ...personalDetails, email: "other@example.com" })).status, 422);
    assert.equal((await saveDetails(detailsToken, { ...personalDetails, phoneNumber: "555" })).status, 422);
    const incompleteSignIn = await signIn();
    assert.equal(incompleteSignIn.status, 401);
    assert.equal((await incompleteSignIn.json()).code, "SIGN_IN_INVALID_CREDENTIALS");
    const emailCountBeforeDetails = messages.length;
    const detailsResults = await Promise.all([saveDetails(detailsToken), saveDetails(detailsToken)]);
    assert.deepEqual(detailsResults.map(({ status }) => status).sort(), [204, 401]);
    const account = await prisma.signupPassword.findUniqueOrThrow({ where: { email } });
    assert.equal(account.firstName, "José & Alex");
    assert.equal(account.lastName, personalDetails.lastName);
    assert.equal(account.phoneNumber, personalDetails.phoneNumber);
    assert.ok(account.detailsCompletedAt);
    assert.deepEqual(account.termsPrivacyAcceptedAt, acceptedAt);
    assert.equal(account.detailsTokenHash, null);
    assert.equal(messages.length, emailCountBeforeDetails + 1);
    const welcome = messages.at(-1);
    assert.equal(welcome.to, email);
    assert.equal(welcome.subject, "Welcome to HRMS Cloud");
    assert.match(welcome.text, /Hi José & Alex,/);
    assert.match(welcome.html, /Hi José &amp; Alex,/);
    assert.ok(welcome.html.includes(new URL("/sign-in", process.env.FRONTEND_URL).href));

    const onboarding = detailsResults.find(({ status }) => status === 204).headers.getSetCookie()
      .find((value) => value.startsWith("hrms_workspace_onboarding="));
    assert.match(onboarding, /Path=\/api\/v1\/onboarding.*HttpOnly/);
    const [onboardingCookie] = onboarding.split(";");
    const enrollment = detailsResults.find(({ status }) => status === 204).headers.getSetCookie()
      .find((value) => value.startsWith("hrms_passkey_enrollment="));
    assert.match(enrollment, /Path=\/api\/v1\/onboarding\/passkey.*HttpOnly/);
    const passkeyStatus = (cookie) => fetch(`${base.replace(/\/signup$/, "")}/onboarding/passkey/status`, {
      headers: { Cookie: cookie },
    });
    const enrollmentCookies = onboardingCookie + "; " + enrollment.split(";")[0];
    assert.equal((await (await passkeyStatus(enrollmentCookies)).json()).code, "PASSKEY_WORKSPACE_REQUIRED");
    const details = {
      name: "Acme Technology", website: "https://example.com", industry: "IT & Software", teamSize: "51–100",
      country: "in", timeZone: "Asia/Kolkata", currency: "INR",
    };
    const createWorkspace = (cookie, body = details) => fetch(`${base.replace(/\/signup$/, "")}/onboarding/workspace`, {
      method: "POST", headers: { ...headers, ...(cookie && { Cookie: cookie }) }, body: JSON.stringify(body),
    });
    assert.equal((await createWorkspace()).status, 401);
    assert.equal((await createWorkspace(onboardingCookie, { ...details, timeZone: "invalid" })).status, 422);
    const workspaceResults = await Promise.all([createWorkspace(onboardingCookie), createWorkspace(onboardingCookie)]);
    assert.deepEqual(workspaceResults.map(({ status }) => status).sort(), [200, 201]);
    const [firstWorkspace, secondWorkspace] = await Promise.all(workspaceResults.map((response) => response.json()));
    assert.deepEqual(firstWorkspace.data, secondWorkspace.data);
    assert.equal((await passkeyStatus(enrollmentCookies)).status, 200);
    assert.equal((await (await passkeyStatus(onboardingCookie)).json()).code, "PASSKEY_REAUTH_REQUIRED");
    const workspace = await prisma.organization.findUniqueOrThrow({ where: { ownerEmail: email } });
    for (const [field, value] of Object.entries({ ...details, country: "IN" })) assert.equal(workspace[field], value);

    const signedIn = await signIn(` ${email.toUpperCase()} `);
    assert.equal(signedIn.status, 200);
    assert.deepEqual(await signedIn.json(), { success: true, message: "Sign-in successful.", data: { next: "two-factor-required" } });
    assert.ok(signedIn.headers.getSetCookie().some((cookie) => cookie.startsWith("hrms_workspace_onboarding=")));
    const signInKeys = [];
    for await (const keys of redis.scanIterator({ MATCH: `${redisPrefix}rate-limit:sign-in*:*` })) {
      signInKeys.push(...keys);
    }
    assert.equal(signInKeys.length, 2);
    let hits = await redis.mGet(signInKeys);
    for (let attempt = 0; attempt < 20 && hits.some((value) => value !== "1"); attempt++) {
      await delay(50);
      hits = await redis.mGet(signInKeys);
    }
    assert.deepEqual(hits, ["1", "1"]);
    const wrongPassword = await signIn(email, "incorrect-password");
    const unknownEmail = await signIn(newEmail());
    assert.equal(wrongPassword.status, 401);
    assert.equal(unknownEmail.status, 401);
    assert.deepEqual(await wrongPassword.json(), await unknownEmail.json());

  } finally {
    server.close();
    await prisma.organization.deleteMany({ where: { ownerEmail: email } });
    await prisma.signupPassword.deleteMany({ where: { email } });
  }
});

await test("keeps signup complete when the welcome email fails", async () => {
  const email = newEmail();
  const details = issueSignupDetailsCredential(new Date());
  await prisma.signupPassword.create({ data: {
    email, passwordHash: "test-fixture", detailsTokenHash: details.hash, detailsTokenExpiresAt: details.expiresAt,
  } });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  let attempts = 0;
  deliver = async () => {
    attempts++;
    throw new EmailDeliveryError("failed");
  };

  try {
    const submit = () => fetch(`http://127.0.0.1:${server.address().port}/api/v1/signup/personal-details`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: `hrms_signup_details=${details.token}` },
      body: JSON.stringify({ firstName: "Alex", lastName: "Mower", phoneNumber: "+919876543210" }),
    });
    assert.equal((await submit()).status, 204);
    assert.equal((await submit()).status, 401);
    assert.equal(attempts, 1);
    const account = await prisma.signupPassword.findUniqueOrThrow({ where: { email } });
    assert.ok(account.detailsCompletedAt);
  } finally {
    deliver = async () => {};
    server.close();
    await prisma.signupPassword.deleteMany({ where: { email } });
  }
});

await test("resets a completed account with a verified, single-use reset credential", async () => {
  const email = newEmail();
  const unknown = newEmail();
  const incomplete = newEmail();
  const originalPassword = `Original1!${randomUUID()}`;
  const originalHash = await hashPassword(originalPassword);
  const resetKey = hash(`password-reset:${email}`);
  keys.push(resetKey, hash(`password-reset:${unknown}`), hash(`password-reset:${incomplete}`));
  await prisma.signupPassword.createMany({ data: [
    { email, passwordHash: originalHash, detailsCompletedAt: new Date() },
    { email: incomplete, passwordHash: "draft" },
  ] });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const post = (path, body, cookie) => fetch(`${base}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) Chrome/124.0.0.0 Safari/537.36",
      ...(cookie && { Cookie: cookie }),
    },
    body: JSON.stringify(body),
  });

  try {
    const before = messages.length;
    for (const address of [unknown, incomplete]) {
      const rejected = await post("/password-reset/email", { email: address });
      assert.equal(rejected.status, 404);
      assert.equal((await rejected.json()).code, "RESET_EMAIL_NOT_FOUND");
    }
    assert.equal(messages.length, before);

    const started = await post("/password-reset/email", { email: `  ${email.toUpperCase()}  ` });
    assert.equal(started.status, 201);
    assert.equal(started.headers.get("Retry-After"), "30");
    const { data } = await started.json();
    assert.equal(data.maskedEmail, "o••••@example.com");
    assert.equal(messages.at(-1).to, email);
    assert.match(messages.at(-1).subject, /Reset your HRMS Cloud password/);
    assert.match(messages.at(-1).html, /Didn't request a password reset|Didn&#39;t request a password reset/);
    const record = await prisma.emailVerificationChallenge.findUniqueOrThrow({ where: { id: data.id } });
    assert.equal(record.recipientKey, resetKey);
    assert.equal(record.purpose, "PASSWORD_RESET");
    assert.equal(record.codeExpiresAt.getTime() - record.deliveredAt.getTime(), 600_000);

    const path = `/password-reset/email/${data.id}`;
    const firstCode = sentCode();
    assert.equal((await post(`/signup/email/${data.id}/verify`, { code: firstCode })).status, 410);
    assert.equal((await post(`${path}/resend`)).status, 429);
    const wrong = await post(`${path}/verify`, { code: wrongCode(firstCode) });
    assert.equal(wrong.status, 400);
    assert.equal((await wrong.json()).code, "EMAIL_CODE_INVALID");
    await prisma.emailVerificationChallenge.update({ where: { id: data.id }, data: { codeExpiresAt: new Date(0) } });
    const expired = await post(`${path}/verify`, { code: firstCode });
    assert.equal(expired.status, 400);
    assert.equal((await expired.json()).code, "EMAIL_CODE_EXPIRED");

    await prisma.emailVerificationRecipient.update({ where: { key: resetKey }, data: { nextSendAt: new Date(0) } });
    assert.equal((await post(`${path}/resend`)).status, 204);
    const replacement = sentCode();
    assert.notEqual(replacement, firstCode);
    const verified = await post(`${path}/verify`, { code: replacement });
    assert.equal(verified.status, 204);
    const cookie = verified.headers.get("Set-Cookie");
    assert.match(cookie, /^hrms_password_reset_verification=.*Path=\/api\/v1\/password-reset.*HttpOnly/);
    const token = cookie.match(/^hrms_password_reset_verification=([^;]+)/)[1];
    const password = `Test1!${randomUUID()}`;
    assert.equal((await post("/signup/password", { password, confirmation: password }, `hrms_signup_verification=${token}`)).status, 401);
    assert.equal((await post(`${path}/verify`, { code: replacement })).status, 410);
    assert.equal(safeRequestPath(`${path}/verify`), "/password-reset/email/:challenge/verify");
    assert.equal((await prisma.signupPassword.findUniqueOrThrow({ where: { email } })).passwordHash, originalHash);

    const passwordPath = "/password-reset/password";
    const newPassword = { password, confirmation: password };
    const [resetCookie] = cookie.split(";");
    assert.equal((await post(passwordPath, newPassword)).status, 401);
    assert.equal((await fetch(`${base}${passwordPath}/status`)).status, 401);
    const resetStatus = () => fetch(`${base}${passwordPath}/status`, { headers: { Cookie: resetCookie } });
    assert.equal((await resetStatus()).status, 204);
    assert.equal((await post(passwordPath, { ...newPassword, confirmation: "different" }, resetCookie)).status, 422);
    const grant = await prisma.emailVerificationChallenge.findUniqueOrThrow({ where: { id: data.id } });
    await prisma.emailVerificationChallenge.update({ where: { id: data.id }, data: { registrationExpiresAt: new Date(0) } });
    assert.equal((await post(passwordPath, newPassword, resetCookie)).status, 401);
    await prisma.emailVerificationChallenge.update({ where: { id: data.id }, data: { registrationExpiresAt: grant.registrationExpiresAt } });

    await prisma.emailVerificationRecipient.update({ where: { key: resetKey }, data: { nextSendAt: new Date(0) } });
    const second = await post("/password-reset/email", { email });
    assert.equal(second.status, 201);
    const { data: secondChallenge } = await second.json();
    const secondVerify = await post(`/password-reset/email/${secondChallenge.id}/verify`, { code: sentCode() });
    assert.equal(secondVerify.status, 204);
    const [otherResetCookie] = secondVerify.headers.get("Set-Cookie").split(";");

    const emailsBeforeUpdate = messages.length;
    const outcomes = await Promise.all([post(passwordPath, newPassword, resetCookie), post(passwordPath, newPassword, resetCookie)]);
    assert.deepEqual(outcomes.map(({ status }) => status).sort(), [204, 401]);
    assert.equal((await resetStatus()).status, 401);
    assert.match(outcomes.find(({ status }) => status === 204).headers.get("Set-Cookie"), /^hrms_password_reset_verification=;/);
    assert.equal((await post(passwordPath, newPassword, otherResetCookie)).status, 401);
    assert.equal(messages.length, emailsBeforeUpdate + 1);
    const notification = messages.at(-1);
    assert.equal(notification.to, email);
    assert.equal(notification.subject, "Your password has been reset | HRMS Cloud");
    assert.match(notification.text, /Date and time: .* IST/);
    assert.match(notification.text, /Device: Chrome on macOS/);
    assert.match(notification.text, /Approximate location: Unavailable/);
    assert.match(notification.text, /IP address: 127\.0\.0\.1/);
    assert.ok(notification.html.includes(new URL("/forgot-password", process.env.FRONTEND_URL).href));
    assert.ok(!notification.text.includes(password));
    const updated = await prisma.signupPassword.findUniqueOrThrow({ where: { email } });
    assert.match(updated.passwordHash, /^\$argon2id\$/);
    assert.equal((await post("/sign-in", { email, password: originalPassword })).status, 401);
    assert.equal((await post("/sign-in", { email, password })).status, 200);
  } finally {
    server.close();
    await prisma.signupPassword.deleteMany({ where: { email: { in: [email, incomplete] } } });
  }
});

// This deliberately exhausts the shared limiter, so run it after the sign-in cases above.
await test("rate limits repeated sign-in attempts", async () => {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/v1/sign-in`;
    const attempts = await Promise.all(Array.from({ length: 11 }, () => fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "fixture@example.com", password: "" }),
    })));
    assert.ok(attempts.some(({ status }) => status === 422));
    const limited = attempts.find(({ status }) => status === 429);
    assert.ok(limited);
    assert.equal((await limited.json()).code, "SIGN_IN_RATE_LIMIT");
  } finally {
    server.close();
  }
});

try {
  await cleanup();
} finally {
  try {
    for await (const keys of redis.scanIterator({ MATCH: `${redisPrefix}rate-limit:*` })) {
      if (keys.length) await redis.del(keys);
    }
  } finally {
    disconnectRedis();
  }
}
