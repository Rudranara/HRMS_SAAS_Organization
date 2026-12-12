import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, mock, test } from "node:test";
import { hash } from "argon2";
import jwt from "jsonwebtoken";
import { generate } from "otplib";

const origin = "http://localhost:3001";
const clientId = "fixture.apps.googleusercontent.com";
const redirectUri = "http://localhost:5001/api/v1/auth/google/callback";
const envPrefix = `hrms:test:google:${randomUUID()}:`;
Object.assign(process.env, {
  NODE_ENV: "test", APP_NAME: "Google Signup Test", PORT: "5001", API_PREFIX: "/api/v1",
  FRONTEND_URL: origin, DATABASE_URL: "mysql://root:hrms_test_only@127.0.0.1:33317/hrms_saas_organization",
  REDIS_URL: "redis://127.0.0.1:36379/15", REDIS_KEY_PREFIX: envPrefix, REDIS_CONNECT_TIMEOUT_MS: "1000",
  GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: "test-only", GOOGLE_REDIRECT_URI: redirectUri,
  EMAIL_OTP_HASH_KEY: randomBytes(32).toString("hex"), TURNSTILE_SECRET_KEY: "mock-turnstile",
  TOTP_ACTIVE_KEY_ID: "fixture", TOTP_ENCRYPTION_KEYS: JSON.stringify({ fixture: randomBytes(32).toString("hex") }),
  SMTP_HOST: "mail.example.com", SMTP_PORT: "2525", SMTP_SECURE: "false", SMTP_USER: "fixture",
  SMTP_PASSWORD: "fixture", MAIL_FROM_NAME: "Test", MAIL_FROM_EMAIL: "test@example.com", LOG_LEVEL: "silent",
  SMS_LIVE_ENABLED: "false",
});

const messages = [];
mock.module(new URL("../dist/services/email.service.js", import.meta.url), {
  exports: { EmailDeliveryError: class extends Error {}, sendEmail: async (message) => { messages.push(message); } },
});
const database = await import("../dist/database/prisma.js");
const { prisma } = database;
let failGoogleAccountLookup = false;
mock.module(new URL("../dist/database/prisma.js", import.meta.url), {
  exports: { ...database, prisma: new Proxy(prisma, {
    get(target, property) {
      if (property === "signupPassword" && failGoogleAccountLookup) throw new Error("Fixture database failure");
      return Reflect.get(target, property, target);
    },
  }) },
});
const { redis, connectRedis, disconnectRedis } = await import("../dist/database/redis.js");
const { default: app } = await import("../dist/app.js");
await connectRedis();
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const base = `http://127.0.0.1:${server.address().port}/api/v1`;
const realFetch = globalThis.fetch;
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const invalidKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
const pendingCodes = new Map();
const emails = [];
const googleEmail = () => {
  const email = `google-signup-${randomUUID()}@gmail.com`;
  emails.push(email);
  return email;
};

mock.method(globalThis, "fetch", async (input, init) => {
  if (String(input).startsWith(base + "/")) return realFetch(input, init);
  if (String(input) === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
    assert.fail("Google signup must not call Turnstile");
  }
  if (String(input) === "https://www.googleapis.com/oauth2/v3/certs") {
    return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "fixture", alg: "RS256", use: "sig" }] },
      { headers: { "Cache-Control": "public, max-age=300" } });
  }
  assert.equal(String(input), "https://oauth2.googleapis.com/token");
  const { body } = init;
  const pending = pendingCodes.get(body.get("code"));
  assert.ok(pending);
  pendingCodes.delete(body.get("code"));
  assert.equal(body.get("grant_type"), "authorization_code");
  assert.equal(body.get("redirect_uri"), redirectUri);
  assert.equal(body.get("client_id"), clientId);
  assert.equal(createHash("sha256").update(body.get("code_verifier")).digest("base64url"), pending.challenge);
  const claims = { iss: "https://accounts.google.com", aud: clientId, exp: Math.floor(Date.now() / 1000) + 300,
    email_verified: true, given_name: "Google", family_name: "Fixture", ...pending.claims };
  return Response.json({ id_token: jwt.sign(claims, pending.key ?? privateKey, { algorithm: "RS256", keyid: "fixture" }) });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.organization.deleteMany({ where: { ownerEmail: { in: emails } } });
  await prisma.signupPassword.deleteMany({ where: { email: { in: emails } } });
  await prisma.$disconnect();
  disconnectRedis();
});

function request(path, { body, cookie, from = origin, method = body ? "POST" : "GET" } = {}) {
  return fetch(base + path, {
    method, redirect: "manual",
    headers: { Origin: from, ...(cookie && { Cookie: cookie }), ...(body && { "Content-Type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
}

function sessionCookie(response, name) {
  const cookie = response.headers.getSetCookie().find((value) => value.startsWith(`${name}=`) && !value.startsWith(`${name}=;`));
  assert.ok(cookie, `Expected ${name} cookie`);
  assert.match(cookie, /HttpOnly/i);
  return cookie.split(";", 1)[0];
}

async function start(body, entry, route = "signup") {
  const path = `/auth/google/${route}${entry ? `?${new URLSearchParams({ entry })}` : ""}`;
  const response = await request(path, { method: "POST", body });
  assert.equal(response.status, 200);
  const browser = sessionCookie(response, "hrms_google_signup");
  const url = new URL((await response.json()).data.authorizationUrl);
  assert.equal(url.origin, "https://accounts.google.com");
  assert.equal(url.searchParams.get("scope"), "openid email profile");
  assert.equal(url.searchParams.get("prompt"), "select_account");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("redirect_uri"), redirectUri);
  assert.equal(url.searchParams.has("client_secret"), false);
  assert.equal(url.searchParams.has("code_verifier"), false);
  return { browser, state: url.searchParams.get("state"), nonce: url.searchParams.get("nonce"), challenge: url.searchParams.get("code_challenge") };
}

function startSignIn(entry) {
  return start(undefined, entry, "sign-in");
}

async function finish(transaction, options = {}) {
  const code = randomUUID();
  pendingCodes.set(code, { claims: { nonce: transaction.nonce, ...options.claims }, challenge: transaction.challenge, key: options.key });
  const query = new URLSearchParams({ ...options.query, state: transaction.state, code });
  const response = await request(`/auth/google/callback?${query}`, { cookie: transaction.browser });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("cache-control"), "no-store");
  return response;
}

test("rejects foreign origins and starts Google authorization without a request body", async () => {
  const foreign = await request("/auth/google/signup", { method: "POST", from: "https://other.example" });
  assert.equal(foreign.status, 403);
  assert.doesNotMatch(foreign.headers.get("ratelimit") ?? "", /google-signup/);
  const flow = await start();
  const cancel = await request(`/auth/google/callback?state=${flow.state}&error=access_denied`, { cookie: flow.browser });
  assert.equal(cancel.headers.get("location"), `${origin}/sign-up#google=cancelled`);
});

test("handles cancellation, invalid state, browser mismatch, expiry and replay", async () => {
  const flow = await start();
  const path = `/auth/google/callback?state=${flow.state}&error=access_denied`;
  const other = await start();
  assert.equal((await request(path, { cookie: other.browser })).headers.get("location"), `${origin}/sign-up#google=expired`);
  assert.equal((await request(path.replace(flow.state, "invalid"), { cookie: flow.browser })).headers.get("location"), `${origin}/sign-up#google=expired`);
  assert.equal((await request(path, { cookie: flow.browser })).headers.get("location"), `${origin}/sign-up#google=cancelled`);
  assert.equal((await request(path, { cookie: flow.browser })).headers.get("location"), `${origin}/sign-up#google=expired`);
  const [key] = await redis.keys(`${envPrefix}session:google-signup:*`);
  assert.ok(await redis.pTTL(key) > 0);
  await redis.pExpireAt(key, Date.now() - 1);
  assert.equal((await request(`/auth/google/callback?state=${other.state}&error=access_denied`, { cookie: other.browser })).headers.get("location"), `${origin}/sign-up#google=expired`);
});

test("returns Google cancellation to the trusted signup entry page", async () => {
  for (const [entry, path] of [["more-options", "/sign-up/more-options"], ["https://other.example", "/sign-up"]]) {
    const flow = await start(undefined, entry);
    const cancel = await request(`/auth/google/callback?state=${flow.state}&error=access_denied`, { cookie: flow.browser });
    assert.equal(cancel.headers.get("location"), `${origin}${path}#google=cancelled`);
  }
});

test("protects sign-in state, browser binding, expiry and replay", async () => {
  const foreign = await request("/auth/google/sign-in", { method: "POST", from: "https://other.example" });
  assert.equal(foreign.status, 403);
  assert.doesNotMatch(foreign.headers.get("ratelimit") ?? "", /google-sign-in/);
  const flow = await startSignIn("signup");
  const path = `/auth/google/callback?state=${flow.state}&error=access_denied&entry=signup`;
  const invalid = path.replace(flow.state, `sign-in.${randomBytes(32).toString("base64url")}`);
  assert.equal((await request(invalid, { cookie: flow.browser })).headers.get("location"), `${origin}/sign-in#google=expired`);
  assert.equal((await request(path)).headers.get("location"), `${origin}/sign-in#google=expired`);
  const cancelled = await request(path, { cookie: flow.browser });
  assert.equal(cancelled.headers.get("location"), `${origin}/sign-in#google=cancelled`);
  assert.equal((await request(path, { cookie: flow.browser })).headers.get("location"), `${origin}/sign-in#google=expired`);

  const priorKeys = new Set(await redis.keys(`${envPrefix}session:google-signup:*`));
  const fresh = await startSignIn();
  const [key] = (await redis.keys(`${envPrefix}session:google-signup:*`)).filter((value) => !priorKeys.has(value));
  assert.ok(await redis.pTTL(key) > 0);
  await redis.pExpireAt(key, Date.now() - 1);
  assert.equal((await request(`/auth/google/callback?state=${fresh.state}&code=unused`, { cookie: fresh.browser })).headers.get("location"), `${origin}/sign-in#google=expired`);
});

test("uses the stored intent and rejects unknown or email-only sign-in matches the same way", async () => {
  const email = googleEmail();
  const sub = randomUUID();
  const unknown = await finish(await startSignIn(), { claims: { email, sub }, query: { intent: "signup", entry: "signup" } });
  assert.equal(unknown.headers.get("location"), `${origin}/sign-in#google=unlinked`);
  assert.equal(unknown.headers.getSetCookie().length, 0);
  assert.equal(await prisma.signupPassword.count({ where: { email } }), 0);

  const collisionEmail = googleEmail();
  const passwordHash = await hash("Password-fixture-1!");
  await prisma.signupPassword.create({ data: { email: collisionEmail, passwordHash, detailsCompletedAt: new Date() } });
  const collision = await finish(await startSignIn(), { claims: { email: collisionEmail, sub } });
  assert.equal(collision.headers.get("location"), unknown.headers.get("location"));
  assert.equal(collision.headers.getSetCookie().length, 0);
  const passwordAccount = await prisma.signupPassword.findUniqueOrThrow({ where: { email: collisionEmail } });
  assert.equal(passwordAccount.passwordHash, passwordHash);
  assert.equal(passwordAccount.googleSubject, null);

  const signup = await finish(await start(undefined, "sign-in"), { claims: { email, sub }, query: { intent: "sign-in", entry: "sign-in" } });
  assert.equal(signup.headers.get("location"), `${origin}/sign-up/personal-details`);
  assert.equal(await prisma.signupPassword.count({ where: { googleSubject: Buffer.from(sub) } }), 1);
});

test("returns More sign-in options attempts to their entry page without creating accounts", async () => {
  const flow = await startSignIn("more-options");
  const path = `/auth/google/callback?state=${flow.state}&error=access_denied&entry=signup`;
  assert.equal((await request(path, { cookie: flow.browser })).headers.get("location"), `${origin}/sign-in/more-options#google=cancelled`);
  assert.equal((await request(path, { cookie: flow.browser })).headers.get("location"), `${origin}/sign-in/more-options#google=expired`);
  const email = googleEmail();
  const unlinked = await finish(await startSignIn("more-options"), { claims: { email, sub: randomUUID() }, query: { intent: "signup" } });
  assert.equal(unlinked.headers.get("location"), `${origin}/sign-in/more-options#google=unlinked`);
  assert.equal(await prisma.signupPassword.count({ where: { email } }), 0);
});

test("rejects invalid Google signatures and nonces for sign-in", async () => {
  const email = googleEmail();
  const sub = randomUUID();
  await prisma.signupPassword.create({ data: { email, googleSubject: Buffer.from(sub), detailsCompletedAt: new Date() } });
  for (const options of [{ key: invalidKey, claims: { email, sub } }, { claims: { email, sub, nonce: "invalid" } }]) {
    const response = await finish(await startSignIn(), options);
    assert.equal(response.headers.get("location"), `${origin}/sign-in#google=identity`);
    assert.equal(response.headers.getSetCookie().length, 0);
  }
  assert.equal((await prisma.signupPassword.findUniqueOrThrow({ where: { email } })).onboardingTokenHash, null);
});

test("sign-in issues no session when the OAuth transaction or account lookup fails", async (t) => {
  const email = googleEmail();
  const sub = randomUUID();
  await prisma.signupPassword.create({ data: { email, googleSubject: Buffer.from(sub), detailsCompletedAt: new Date() } });
  const send = redis.sendCommand.bind(redis);
  const redisFailure = t.mock.method(redis, "sendCommand", (args, options) => {
    if (args[0] === "GETDEL") return Promise.reject(new Error("Fixture Redis failure"));
    return send(args, options);
  });
  const withoutState = await finish(await startSignIn(), { claims: { email, sub } });
  assert.equal(withoutState.headers.get("location"), `${origin}/sign-in#google=failed`);
  assert.equal(withoutState.headers.getSetCookie().length, 0);
  redisFailure.mock.restore();

  failGoogleAccountLookup = true;
  try {
    const withoutAccount = await finish(await startSignIn(), { claims: { email, sub } });
    assert.equal(withoutAccount.headers.get("location"), `${origin}/sign-in#google=failed`);
    assert.equal(withoutAccount.headers.getSetCookie().length, 0);
  } finally {
    failGoogleAccountLookup = false;
  }
  assert.equal((await prisma.signupPassword.findUniqueOrThrow({ where: { email } })).onboardingTokenHash, null);
});

test("rejects invalid signatures, nonce, issuer, audience, expiry and non-authoritative email", async () => {
  const identity = { email: googleEmail(), sub: randomUUID() };
  for (const [claims, key] of [
    [{}, invalidKey], [{ nonce: "wrong" }], [{ iss: "https://other.example" }],
    [{ aud: "another-client" }], [{ exp: 1 }], [{ sub: "" }],
  ]) {
    const response = await finish(await start(), { claims: { ...identity, ...claims }, key });
    assert.equal(response.headers.get("location"), `${origin}/sign-up#google=identity`);
  }
  for (const claims of [{ email_verified: false }, { email: "verified@third-party.example" }]) {
    const response = await finish(await start(), { claims: { ...identity, ...claims } });
    assert.equal(response.headers.get("location"), `${origin}/sign-up#google=email`);
  }
  assert.equal(await prisma.signupPassword.count({ where: { googleSubject: Buffer.from(identity.sub) } }), 0);
});

test("rejects email collisions with unfinished or completed password accounts and a different Google subject", async () => {
  const passwordHash = await hash("Password-fixture-1!");
  for (const detailsCompletedAt of [null, new Date()]) {
    const email = googleEmail();
    await prisma.signupPassword.create({ data: { email, passwordHash, detailsCompletedAt } });
    const response = await finish(await start(), { claims: { email, sub: randomUUID() } });
    assert.equal(response.headers.get("location"), `${origin}/sign-up#google=existing`);
    const row = await prisma.signupPassword.findUniqueOrThrow({ where: { email } });
    assert.equal(row.passwordHash, passwordHash);
    assert.equal(row.googleSubject, null);
  }
  const email = googleEmail();
  await finish(await start(), { claims: { email, sub: randomUUID() } });
  const collision = await finish(await start(), { claims: { email, sub: randomUUID() } });
  assert.equal(collision.headers.get("location"), `${origin}/sign-up#google=existing`);
  assert.equal((await prisma.signupPassword.findUniqueOrThrow({ where: { email } })).marketingOptInAt, null);
});

const personalDetails = { firstName: "Google", lastName: "Fixture", phoneNumber: "+919876543210" };

test("requires consent before creating an onboarding session and enforces authenticator enrollment after resuming", async () => {
  const email = googleEmail();
  const claims = { email, sub: randomUUID() };
  const signUpAgain = async () => finish(await start(), { claims });
  const withPrematureConsent = async () => finish(await start({ termsAccepted: true, marketingConsent: true }), { claims });
  const responses = await Promise.all([withPrematureConsent(), withPrematureConsent()]);
  for (const response of responses) assert.equal(response.headers.get("location"), `${origin}/sign-up/personal-details`);
  assert.equal(await prisma.signupPassword.count({ where: { googleSubject: Buffer.from(claims.sub) } }), 1);
  const account = await prisma.signupPassword.findUniqueOrThrow({ where: { email } });
  assert.equal(account.passwordHash, null);
  assert.equal(account.termsPrivacyAcceptedAt, null);
  assert.equal(account.marketingOptInAt, null);
  assert.equal(account.detailsCompletedAt, null);
  assert.equal(account.onboardingTokenHash, null);
  assert.equal((await request("/onboarding/profile")).status, 401);
  assert.equal((await request("/signup/personal-details")).status, 401);

  const resumed = await finish(await startSignIn(), { claims });
  assert.equal(resumed.headers.get("location"), `${origin}/sign-up/personal-details`);
  const detailsCookie = sessionCookie(resumed, "hrms_signup_details");
  const details = await request("/signup/personal-details", { cookie: detailsCookie });
  assert.deepEqual(await details.json(), { email, firstName: "Google", lastName: "Fixture", requiresLegalConsent: true });
  assert.equal((await request("/onboarding/profile", { cookie: detailsCookie })).status, 401);
  const workspaceBody = { name: "Google Signup Test", industry: "Technology", teamSize: "1–10", country: "IN", timeZone: "Asia/Kolkata", currency: "INR" };
  assert.equal((await request("/onboarding/workspace", { cookie: detailsCookie, body: workspaceBody })).status, 401);
  for (const body of [personalDetails, { ...personalDetails, termsAccepted: false, marketingConsent: true }]) {
    const refused = await request("/signup/personal-details", { cookie: detailsCookie, body });
    assert.equal(refused.status, 400);
    assert.equal((await refused.json()).code, "SIGNUP_LEGAL_CONSENT_REQUIRED");
    assert.equal(refused.headers.getSetCookie().length, 0);
  }
  assert.equal((await prisma.signupPassword.findUniqueOrThrow({ where: { email } })).onboardingTokenHash, null);
  const welcomeCount = messages.length;
  const personal = await request("/signup/personal-details", { cookie: detailsCookie,
    body: { ...personalDetails, termsAccepted: true } });
  assert.equal(personal.status, 204);
  assert.equal(messages.length, welcomeCount + 1);
  const completedAccount = await prisma.signupPassword.findUniqueOrThrow({ where: { email } });
  assert.deepEqual(completedAccount.termsPrivacyAcceptedAt, completedAccount.detailsCompletedAt);
  assert.equal(completedAccount.marketingOptInAt, null);
  assert.equal((await request("/signup/personal-details", { cookie: detailsCookie })).status, 401);
  const business = await finish(await startSignIn(), { claims });
  assert.equal(business.headers.get("location"), `${origin}/onboarding`);
  let onboarding = sessionCookie(business, "hrms_workspace_onboarding");
  const beforeWorkspace = await request("/onboarding/profile", { cookie: onboarding });
  assert.equal(beforeWorkspace.status, 403);
  assert.equal((await beforeWorkspace.json()).code, "WORKSPACE_REQUIRED");
  const workspace = await request("/onboarding/workspace", { cookie: onboarding, body: workspaceBody });
  assert.equal(workspace.status, 201);
  const setup = await finish(await startSignIn(), { claims });
  assert.equal(setup.headers.get("location"), `${origin}/two-factor-required`);
  onboarding = sessionCookie(setup, "hrms_workspace_onboarding");
  const beforeTotp = await request("/onboarding/profile", { cookie: onboarding });
  assert.equal(beforeTotp.status, 403);
  assert.equal((await beforeTotp.json()).code, "TWO_FACTOR_SETUP_REQUIRED");
  const enrollment = await request("/onboarding/totp/enrollment", { cookie: onboarding, body: { action: "start" } });
  assert.equal(enrollment.status, 200);
  const { manualKey, enrollmentId } = (await enrollment.json()).data;
  const code = await generate({ secret: manualKey, algorithm: "sha1", period: 30, digits: 6 });
  const confirmation = await request("/onboarding/totp/enrollment/confirm", {
    cookie: `${onboarding}; ${sessionCookie(enrollment, "hrms_totp_enrollment")}`, body: { code, enrollmentId },
  });
  assert.equal(confirmation.status, 200);
  const { recoveryCodes } = (await confirmation.json()).data;
  assert.equal((await request("/onboarding/profile", { cookie: onboarding })).status, 200);

  const reset = await request("/password-reset/email", { body: { email } });
  assert.equal(reset.status, 404);
  const changedEmail = googleEmail();
  const returning = await finish(await startSignIn(), { claims: { ...claims, email: changedEmail } });
  assert.equal(returning.headers.get("location"), `${origin}/verify-authenticator`);
  assert.equal(await prisma.signupPassword.count({ where: { email: changedEmail } }), 0);
  const secondFactor = sessionCookie(returning, "hrms_sign_in_totp");
  assert.equal((await request("/onboarding/profile", { cookie: secondFactor })).status, 401);
  assert.equal((await request("/sign-in/totp/email/send", { cookie: secondFactor, body: { resend: false } })).status, 403);
  const verified = await request("/sign-in/totp/recovery-code", { cookie: secondFactor, body: { code: recoveryCodes[0] } });
  assert.equal(verified.status, 200);
  assert.equal((await request("/onboarding/profile", { cookie: sessionCookie(verified, "hrms_workspace_onboarding") })).status, 200);
  assert.equal((await signUpAgain()).headers.get("location"), `${origin}/verify-authenticator`);
});

test("records explicit marketing opt-in and preserves consent on a previously accepted signup", async () => {
  const optInEmail = googleEmail();
  const optIn = await finish(await start(), { claims: { email: optInEmail, sub: randomUUID() } });
  const saved = await request("/signup/personal-details", { cookie: sessionCookie(optIn, "hrms_signup_details"),
    body: { ...personalDetails, termsAccepted: true, marketingConsent: true } });
  assert.equal(saved.status, 204);
  const optedIn = await prisma.signupPassword.findUniqueOrThrow({ where: { email: optInEmail } });
  assert.ok(optedIn.marketingOptInAt instanceof Date);
  assert.deepEqual(optedIn.marketingOptInAt, optedIn.termsPrivacyAcceptedAt);

  const email = googleEmail();
  const sub = randomUUID();
  const acceptedAt = new Date("2026-01-01T00:00:00Z");
  await prisma.signupPassword.create({ data: { email, googleSubject: Buffer.from(sub), termsPrivacyAcceptedAt: acceptedAt } });
  const resumed = await finish(await start(), { claims: { email, sub } });
  const cookie = sessionCookie(resumed, "hrms_signup_details");
  const details = await request("/signup/personal-details", { cookie });
  assert.equal((await details.json()).requiresLegalConsent, false);
  assert.equal((await request("/signup/personal-details", { cookie, body: personalDetails })).status, 204);
  const account = await prisma.signupPassword.findUniqueOrThrow({ where: { email } });
  assert.deepEqual(account.termsPrivacyAcceptedAt, acceptedAt);
  assert.equal(account.marketingOptInAt, null);
});

test("rate limits Google signup and sign-in independently of each other and email signup", async () => {
  for (const [route, policy] of [["signup", "google-signup"], ["sign-in", "google-sign-in"]]) {
    let response;
    for (let attempt = 0; attempt < 31; attempt++) {
      response = await request(`/auth/google/${route}`, { method: "POST" });
      if (response.status === 429) break;
      assert.equal(response.status, 200);
    }
    assert.equal(response.status, 429);
    assert.ok(response.headers.get("ratelimit").includes(policy));
    if (route === "signup") await startSignIn();
  }
  assert.equal((await request("/signup/email", { body: { email: "invalid" } })).status, 422);
});
