import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { startPasskeyFixture } from "../../backend/tests/passkey-fixture.mjs";

const frontendPort = 33001;
const backendPort = 35321;
const origin = `http://localhost:${frontendPort}`;
const frontendDir = fileURLToPath(new URL("../", import.meta.url));
const nextBin = fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url));

test("Chromium handles Google sign-in and signup, email signup, and passkey authentication", { timeout: 120_000 }, async (t) => {
  const email = `onboarding-${randomUUID()}@example.com`;
  const password = "Mango!Pass2026Cloud";
  const turnstileToken = `isolated-signup-${randomUUID()}`;
  const googleClientId = "browser-fixture.apps.googleusercontent.com";
  const googleRedirect = `http://localhost:${backendPort}/api/v1/auth/google/callback`;
  const googleSubject = randomUUID();
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const googleCodes = new Map();
  Object.assign(process.env, {
    GOOGLE_CLIENT_ID: googleClientId, GOOGLE_CLIENT_SECRET: "browser-fixture", GOOGLE_REDIRECT_URI: googleRedirect,
  });
  const mail = [];
  t.mock.module(new URL("../../backend/dist/services/email.service.js", import.meta.url), {
    exports: {
      EmailDeliveryError: class extends Error {},
      sendEmail: async (message) => { mail.push(message); },
      verifySmtpConnection: async () => {},
    },
  });
  const fetchLocal = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (input, init) => {
    if (String(input) === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
      assert.equal(init.body.get("response"), turnstileToken);
      return Promise.resolve(Response.json({ success: true, action: "sign_up", hostname: "localhost" }));
    }
    if (String(input) === "https://www.googleapis.com/oauth2/v3/certs") {
      return Promise.resolve(Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "browser-fixture", alg: "RS256", use: "sig" }] }));
    }
    if (String(input) === "https://oauth2.googleapis.com/token") {
      const code = init.body.get("code");
      const authorization = googleCodes.get(code);
      assert.ok(authorization);
      googleCodes.delete(code);
      assert.equal(init.body.get("redirect_uri"), googleRedirect);
      assert.equal(createHash("sha256").update(init.body.get("code_verifier")).digest("base64url"), authorization.challenge);
      const now = Math.floor(Date.now() / 1000);
      const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
      const header = encode({ alg: "RS256", kid: "browser-fixture" });
      const claims = encode({ sub: googleSubject, email: "browser-google-fixture@gmail.com", email_verified: true,
        aud: googleClientId, iss: "https://accounts.google.com", iat: now, exp: now + 300, nonce: authorization.nonce });
      const signature = sign("RSA-SHA256", Buffer.from(`${header}.${claims}`), privateKey).toString("base64url");
      return Promise.resolve(Response.json({ id_token: `${header}.${claims}.${signature}` }));
    }
    return fetchLocal(input, init);
  });
  const fixture = await startPasskeyFixture(origin, backendPort);
  t.after(() => fixture.close());
  assert.equal(fixture.api, `http://localhost:${backendPort}/api/v1`);
  const next = spawn(process.execPath, [nextBin, "start", "--hostname", "127.0.0.1", "--port", String(frontendPort)], {
    cwd: frontendDir, env: { ...process.env, NODE_ENV: "production" }, stdio: ["ignore", "inherit", "inherit"],
  });
  t.after(async () => {
    if (next.exitCode !== null || next.signalCode !== null) return;
    const closed = once(next, "close");
    next.kill();
    await closed;
  });
  let ready = false;
  for (let retries = 0; retries < 100 && !ready; retries++) {
    assert.equal(next.exitCode, null, "The isolated Next server must stay running");
    ready = (await fetch(origin + "/verify-authenticator/passkey").catch(() => null))?.ok ?? false;
    if (!ready) await delay(200);
  }
  assert.ok(ready);

  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route("https://challenges.cloudflare.com/turnstile/v0/api.js?*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: `window.turnstile = {
      render(_container, options) {
        queueMicrotask(() => options.callback(${JSON.stringify(turnstileToken)}));
        return "fixture-widget";
      },
      remove() {},
    };
    window.onHrmsTurnstileLoad();`,
  }));
  await page.addInitScript(() => {
    const create = navigator.credentials.create.bind(navigator.credentials);
    navigator.credentials.create = (options) => {
      document.documentElement.dataset.passkeyEnrollment = "started";
      options.signal?.addEventListener("abort", () => {
        document.documentElement.dataset.passkeyEnrollment = "aborted";
      }, { once: true });
      return create(options);
    };
    const get = navigator.credentials.get.bind(navigator.credentials);
    navigator.credentials.get = (options) => {
      document.documentElement.dataset.passkeyPrompt = "started";
      options.signal?.addEventListener("abort", () => {
        document.documentElement.dataset.passkeyPrompt = "aborted";
      }, { once: true });
      return get(options);
    };
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: {
    protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true,
    hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true,
  } });
  for (const route of ["/overview", "/dashboard", "/verify-authenticator/passkey", "/onboarding", "/onboarding/select-method",
    "/onboarding/authenticator", "/onboarding/recovery-codes", "/onboarding/success", "/two-factor-required", "/sign-up/success"]) {
    await page.goto(origin + route);
    await page.waitForURL(origin + "/sign-in");
  }
  for (const route of ["/sign-up/verify-email", "/sign-up/create-password", "/sign-up/personal-details"]) {
    await page.goto(origin + route);
    await page.waitForURL(origin + "/sign-up");
  }
  for (const route of ["/forgot-password/verify-email", "/forgot-password/new-password", "/forgot-password/success"]) {
    await page.goto(origin + route);
    await page.waitForURL(origin + "/forgot-password");
  }

  const authenticatorOnly = await fixture.account();
  await page.goto(origin + "/sign-in");
  assert.equal(await page.getByRole("link", { name: "More sign-in options" }).getAttribute("href"), "/sign-in/more-options");
  await page.getByLabel("Work email").fill(authenticatorOnly.email);
  await page.locator("#sign-in-password").fill(authenticatorOnly.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("link", { name: "Use another method" }).click();
  for (const name of [/^Authenticator app/, /^Email verification/, /^SMS verification/, /^Recovery code/]) {
    await page.getByRole("link", { name }).waitFor();
  }
  assert.equal(await page.getByRole("link", { name: /^Passkey/ }).count(), 0);
  await context.clearCookies();

  const linkedAccount = await fixture.account();
  await fixture.prisma.signupPassword.update({ where: { email: linkedAccount.email }, data: {
    passwordHash: null, googleSubject: Buffer.from(googleSubject), termsPrivacyAcceptedAt: new Date(),
  } });
  const googleAuthorization = "https://accounts.google.com/o/oauth2/v2/auth?*";
  let authorizationAttempts = 0;
  const mockGoogleSignIn = (route) => {
    const url = new URL(route.request().url());
    assert.equal(url.searchParams.get("prompt"), "select_account");
    assert.equal(url.searchParams.get("client_id"), googleClientId);
    const callback = new URL(url.searchParams.get("redirect_uri"));
    assert.equal(callback.href, googleRedirect);
    callback.searchParams.set("state", url.searchParams.get("state"));
    authorizationAttempts++;
    if (authorizationAttempts <= 2) {
      callback.searchParams.set("error", "access_denied");
    } else {
      const code = randomUUID();
      googleCodes.set(code, { nonce: url.searchParams.get("nonce"), challenge: url.searchParams.get("code_challenge") });
      callback.searchParams.set("code", code);
    }
    return route.fulfill({ status: 303, headers: { location: callback.href } });
  };
  await page.route(googleAuthorization, mockGoogleSignIn);
  const signInWithGoogle = page.getByRole("button", { name: "Sign in with Google" });
  const googleSignInRequests = [];
  const recordGoogleSignIn = (request) => {
    const url = new URL(request.url());
    if (request.method() === "POST" && `${url.origin}${url.pathname}` === fixture.api + "/auth/google/sign-in") {
      googleSignInRequests.push({ body: request.postData(), entry: url.searchParams.get("entry") });
    }
  };
  page.on("request", recordGoogleSignIn);
  await page.goto(origin + "/sign-in");
  assert.equal(await page.getByLabel("Work email").inputValue(), "");
  assert.equal(await page.locator("#sign-in-password").inputValue(), "");
  assert.ok(await page.getByRole("checkbox", { name: "Keep me signed in" }).isChecked());
  await signInWithGoogle.evaluate((button) => { button.click(); button.click(); });
  await page.waitForURL(origin + "/sign-in#google=cancelled");
  await page.getByText("Google authorization was cancelled. You can try again.").waitFor();
  assert.deepEqual(googleSignInRequests, [{ body: null, entry: null }]);
  await page.getByRole("link", { name: "More sign-in options" }).click();
  await page.waitForURL(origin + "/sign-in/more-options");
  const continueWithGoogle = page.getByRole("button", { name: "Continue with Google" });
  await continueWithGoogle.click();
  await page.waitForURL(origin + "/sign-in/more-options#google=cancelled");
  await page.getByText("Google authorization was cancelled. You can try again.").waitFor();
  await continueWithGoogle.click();
  await page.waitForURL(origin + "/verify-authenticator");
  assert.deepEqual(googleSignInRequests, [null, "more-options", "more-options"].map((entry) => ({ body: null, entry })));
  assert.equal((await context.request.get(fixture.api + "/onboarding/profile")).status(), 401);
  await page.goto(origin + "/overview");
  await page.waitForURL(origin + "/sign-in");
  await page.goto(origin + "/verify-authenticator");
  await page.locator("#sign-in-authenticator-code").fill(await linkedAccount.code());
  await page.getByRole("button", { name: "Verify and sign in" }).click();
  await page.waitForURL(origin + "/overview");
  await page.getByRole("heading", { name: "Getting started", exact: true }).waitFor();
  const googleAccountProfile = await context.request.get(fixture.api + "/onboarding/profile");
  assert.equal(googleAccountProfile.status(), 200);
  assert.equal((await googleAccountProfile.json()).data.email, linkedAccount.email);
  await page.getByRole("button", { name: "Configure organization" }).click();
  await page.getByRole("dialog", { name: "Organization details" }).getByText("Passkey fixture", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  const workspaceSearch = page.getByRole("searchbox", { name: "Search workspace setup" });
  await workspaceSearch.fill("integrations");
  await page.getByRole("heading", { name: "Integrations", exact: true }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Email domain", exact: true }).count(), 0);
  await workspaceSearch.clear();
  await page.unroute(googleAuthorization, mockGoogleSignIn);
  page.off("request", recordGoogleSignIn);
  await context.clearCookies();

  await page.goto(origin + "/onboarding/passkey");
  await page.waitForURL(origin + "/sign-in");

  const googleRequests = [];
  const googleDetailsSubmissions = [];
  const googleEntry = fixture.api + "/auth/google/signup";
  const matchesGoogleEntry = (url) => `${url.origin}${url.pathname}` === googleEntry;
  const personalDetails = fixture.api + "/signup/personal-details";
  const googleFixtureEmail = "google-fixture@example.com";
  const corsHeaders = {
    "access-control-allow-origin": origin, "access-control-allow-credentials": "true",
    "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST, GET, OPTIONS",
  };
  await page.route(matchesGoogleEntry, async (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: corsHeaders });
    googleRequests.push({ method: route.request().method(), body: route.request().postData(),
      entry: new URL(route.request().url()).searchParams.get("entry") });
    return route.fulfill({ headers: corsHeaders, json: {
      data: { authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth?state=mock" },
    } });
  });
  await page.route(googleAuthorization, (route) => {
    const destinations = ["/sign-up#google=cancelled", "/sign-up/more-options#google=cancelled", "/sign-up/personal-details"];
    return route.fulfill({ status: 303, headers: { location: origin + destinations[googleRequests.length - 1] } });
  });
  await page.route(personalDetails, (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({ headers: corsHeaders, json: {
        email: googleFixtureEmail, firstName: "Google", lastName: "Fixture", requiresLegalConsent: true,
      } });
    }
    if (route.request().method() === "POST") googleDetailsSubmissions.push(route.request().postDataJSON());
    return route.fulfill({ status: 204, headers: corsHeaders });
  });

  await page.goto(origin + "/sign-up");
  const googleButton = page.getByRole("button", { name: "Sign up with Google" });
  const termsCheckbox = page.locator("#accept-terms");
  const marketingCheckbox = page.getByRole("checkbox", { name: /I agree to receive product updates/ });
  const emailContinue = page.getByRole("button", { name: "Continue", exact: true });
  assert.equal(await page.getByLabel("Business email").inputValue(), "");
  assert.equal(await termsCheckbox.isChecked(), false);
  assert.equal(await marketingCheckbox.isChecked(), false);
  assert.ok(await emailContinue.isDisabled());
  assert.ok(await page.getByRole("button", { name: "Verify you are human" }).isEnabled());
  await googleButton.click();
  await page.getByText("Google authorization was cancelled. You can try again.").waitFor({ timeout: 10_000 }).catch(async (error) => {
    throw new Error(`Expected cancellation at ${page.url()}. Signup requests: ${googleRequests.length}. Status: ${await page.getByRole("status").allTextContents()}`, { cause: error });
  });
  const moreSignup = page.getByRole("link", { name: "More sign-up options" });
  await moreSignup.click();
  await page.waitForURL(origin + "/sign-up/more-options");
  await page.getByRole("heading", { name: "More sign-up options" }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Back to sign up" }).getAttribute("href"), "/sign-up");
  assert.equal(await page.getByRole("link", { name: "Sign up with email" }).getAttribute("href"), "/sign-up");
  await googleButton.click();
  await page.waitForURL(origin + "/sign-up/more-options#google=cancelled");
  await page.getByText("Google authorization was cancelled. You can try again.").waitFor();
  await googleButton.click();
  await page.waitForURL(origin + "/sign-up/personal-details");
  await page.getByText(`Verified email ${googleFixtureEmail}`).waitFor();
  assert.equal(await page.getByPlaceholder("First name").inputValue(), "Google");
  assert.equal(await page.getByPlaceholder("Last name").inputValue(), "Fixture");
  assert.deepEqual(googleRequests, [null, "more-options", "more-options"].map((entry) => ({ method: "POST", body: null, entry })));
  assert.equal(await termsCheckbox.isChecked(), false);
  assert.equal(await marketingCheckbox.isChecked(), false);
  const createAccount = page.getByRole("button", { name: "Create account" });
  const phoneNumber = page.getByLabel("Phone number");
  assert.ok(await createAccount.isDisabled());
  await termsCheckbox.check();
  assert.ok(await createAccount.isDisabled());
  await phoneNumber.fill("123");
  assert.ok(await createAccount.isDisabled());
  await phoneNumber.fill("+919876543210");
  assert.ok(await createAccount.isEnabled());
  await page.getByPlaceholder("First name").fill(" ");
  assert.ok(await createAccount.isDisabled());
  await page.getByPlaceholder("First name").fill("Google");
  await termsCheckbox.uncheck();
  assert.ok(await createAccount.isDisabled());
  assert.equal(googleDetailsSubmissions.length, 0);
  await termsCheckbox.check();
  await createAccount.click();
  await page.waitForURL(origin + "/sign-up/success");
  assert.deepEqual(googleDetailsSubmissions, [{
    firstName: "Google", lastName: "Fixture", phoneNumber: "+919876543210", termsAccepted: true, marketingConsent: false,
  }]);
  await page.unroute(matchesGoogleEntry);
  await page.unroute(googleAuthorization);
  await page.unroute(personalDetails);

  await page.goto(origin + "/sign-up");
  await page.getByLabel("Business email").fill(email);
  assert.ok(await emailContinue.isDisabled());
  await page.getByRole("button", { name: "Verify you are human" }).click();
  await page.getByText("Success!", { exact: true }).waitFor();
  assert.ok(await emailContinue.isDisabled());
  await page.locator('label[for="accept-terms"]').first().click();
  const signup = page.waitForResponse((response) => response.url() === fixture.api + "/signup/email" && response.request().method() === "POST");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const signupResponse = await signup;
  assert.ok(signupResponse.ok(), `The signup endpoint returned HTTP ${signupResponse.status()}`);
  await page.waitForURL(origin + "/sign-up/verify-email");
  const code = mail.find((message) => message.to === email)?.text.match(/^\d{6}$/m)?.[0];
  assert.ok(code, "The mocked provider must receive the signup code");
  await page.locator("#verification-code").fill(code);
  await page.getByRole("button", { name: "Verify email" }).click();
  await page.waitForURL(origin + "/sign-up/create-password");
  await page.locator("#new-password").fill(password);
  await page.locator("#confirm-password").fill(password);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.waitForURL(origin + "/sign-up/personal-details");
  assert.ok(await createAccount.isDisabled());
  await page.getByPlaceholder("First name").fill("Passkey");
  await page.getByPlaceholder("Last name").fill("Onboarding");
  const callingCode = page.getByRole("button", { name: "Country calling code: India +91" });
  assert.match(await callingCode.innerText(), /\+91/);
  await page.locator('input[name="phoneNumber"]').fill("+919876543210");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(origin + "/sign-up/success");

  const signupCookies = await context.cookies(fixture.api + "/onboarding/passkey/status");
  const signupProof = signupCookies.find((cookie) => cookie.name === "hrms_passkey_enrollment");
  const onboarding = signupCookies.find((cookie) => cookie.name === "hrms_workspace_onboarding");
  assert.ok(signupProof?.httpOnly);
  assert.ok(onboarding && Math.abs(signupProof.expires - onboarding.expires) < 1);
  assert.equal((await context.request.get(fixture.api + "/onboarding/passkey/status")).status(), 403);
  await page.goto(origin + "/onboarding/select-method");
  await page.waitForURL(origin + "/onboarding");
  await page.goto(origin + "/sign-up/success");

  // Move the server clock beyond the old ten-minute signup credential.
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 11 * 60_000 });
  await page.getByRole("link", { name: "Get started" }).click();
  await page.locator("#organization-name").fill("Passkey Test Workspace");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByText("IT & Software", { exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const country = page.getByRole("button", { name: "Country or region: India", exact: true });
  assert.equal((await country.innerText()).trim(), "India");
  await country.click();
  const countries = page.getByRole("listbox", { name: "Countries or regions" });
  await countries.getByRole("option", { name: "Australia", exact: true }).waitFor();
  assert.doesNotMatch(await countries.innerText(), /\+\d/);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.waitForURL(origin + "/two-factor-required");
  await page.getByRole("heading", { name: "Secure your account" }).waitFor();
  await page.getByRole("link", { name: "Set up two-factor authentication" }).click();
  await page.waitForURL(origin + "/onboarding/select-method");
  assert.equal((await context.request.get(fixture.api + "/onboarding/passkey/status")).status(), 200);

  await context.clearCookies();
  const signIn = async () => {
    await page.goto(origin + "/sign-in");
    await page.getByLabel("Work email").fill(email);
    await page.locator("#sign-in-password").fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
  };
  await signIn();
  await page.waitForURL(origin + "/two-factor-required");
  const setupAction = page.getByRole("link", { name: "Set up two-factor authentication", exact: true });
  await setupAction.waitFor();

  const blockedProfile = await context.request.get(fixture.api + "/onboarding/profile");
  assert.equal(blockedProfile.status(), 403);
  assert.equal((await blockedProfile.json()).code, "TWO_FACTOR_SETUP_REQUIRED");
  await page.goto(origin + "/overview");
  await page.waitForURL(origin + "/two-factor-required");
  await setupAction.waitFor();
  const setupCookie = (await context.cookies(fixture.api + "/onboarding/profile"))
    .find((cookie) => cookie.name === "hrms_workspace_onboarding");
  assert.ok(setupCookie);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.waitForURL(origin + "/sign-in");
  const signedOut = await context.request.get(fixture.api + "/onboarding/profile", {
    headers: { Cookie: `${setupCookie.name}=${setupCookie.value}` },
  });
  assert.equal(signedOut.status(), 401);

  await signIn();
  await setupAction.click();
  await page.waitForURL(origin + "/onboarding/select-method");
  await page.getByRole("link", { name: /^Authenticator app/ }).waitFor();
  await page.getByRole("link", { name: /^Passkey/ }).click();
  await page.waitForURL(origin + "/onboarding/passkey");
  await page.getByRole("button", { name: "Create passkey" }).waitFor();
  assert.equal((await context.request.get(fixture.api + "/onboarding/passkey/status")).status(), 200);
  assert.equal(await page.getByRole("link", { name: "Sign in again" }).count(), 0);
  assert.equal(await page.getByLabel("Fresh authenticator code").count(), 0);
  await cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled: false });
  await page.getByRole("button", { name: "Create passkey" }).click();
  await page.waitForFunction(() => document.documentElement.dataset.passkeyEnrollment === "started");
  await page.getByRole("link", { name: "Back to setup" }).click();
  await page.waitForURL(origin + "/onboarding/select-method");
  await page.waitForFunction(() => document.documentElement.dataset.passkeyEnrollment === "aborted");
  assert.equal((await cdp.send("WebAuthn.getCredentials", { authenticatorId })).credentials.length, 0);
  await cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled: true });
  await page.getByRole("link", { name: /^Passkey/ }).click();
  await page.getByRole("button", { name: "Create passkey" }).click();
  await page.getByText("Passkey created.").waitFor();
  t.mock.timers.reset();
  await page.getByRole("link", { name: "Continue", exact: true }).click();
  await page.waitForURL(origin + "/two-factor-required");
  const { credentials } = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
  assert.equal(credentials.length, 1);
  assert.equal(credentials[0].rpId, "localhost");
  assert.ok(credentials[0].isResidentCredential);
  await context.clearCookies();

  await signIn();
  await page.waitForURL(origin + "/two-factor-required");
  await setupAction.waitFor();
  assert.equal((await (await context.request.get(fixture.api + "/onboarding/profile")).json()).code, "TWO_FACTOR_SETUP_REQUIRED");
  await context.clearCookies();

  await page.goto(origin + "/sign-in");
  assert.equal(await page.getByLabel("Work email").inputValue(), "");
  assert.equal(await page.locator("#sign-in-password").inputValue(), "");
  await page.evaluate(() => {
    const get = navigator.credentials.get;
    navigator.credentials.get = function () {
      navigator.credentials.get = get;
      return Promise.reject(new DOMException("User cancelled the dialog", "NotAllowedError"));
    };
  });
  const passwordless = page.getByRole("button", { name: "Sign in with a passkey", exact: true });
  await passwordless.click();
  await page.getByText(/Passkey sign-in was cancelled/).waitFor();
  assert.equal((await context.request.get(fixture.api + "/onboarding/profile")).status(), 401);
  await passwordless.click();
  await page.waitForURL(origin + "/two-factor-required");
  assert.equal((await (await context.request.get(fixture.api + "/onboarding/profile")).json()).code, "TWO_FACTOR_SETUP_REQUIRED");
  await signIn();
  await page.waitForURL(origin + "/two-factor-required");
  await setupAction.click();
  await page.waitForURL(origin + "/onboarding/select-method");
  const enrollment = page.waitForResponse((response) =>
    response.url().endsWith("/onboarding/totp/enrollment") && response.status() === 200
  );
  await page.getByRole("link", { name: /^Authenticator app/ }).click();
  await page.waitForURL(origin + "/onboarding/authenticator");
  const { data: setup } = await (await enrollment).json();
  await page.locator("#authenticator-code").fill(await fixture.authenticatorCode(setup.manualKey, -30));
  await page.getByRole("button", { name: "Verify and enable" }).click();
  await page.waitForURL(origin + "/onboarding/recovery-codes");
  await page.getByRole("checkbox", { name: "I've saved my recovery codes" }).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.waitForURL(origin + "/verify-authenticator/passkey");
  assert.equal((await context.request.get(fixture.api + "/onboarding/profile")).status(), 401);
  const setupChallenge = await context.request.get(fixture.api + "/sign-in/totp");
  assert.equal(setupChallenge.status(), 200);
  assert.deepEqual((await setupChallenge.json()).data, { passkeyOnly: true, hasPasskey: true });
  await page.getByRole("button", { name: "Continue with passkey" }).click();
  await page.waitForURL(origin + "/overview");
  assert.equal((await context.request.get(fixture.api + "/onboarding/profile")).status(), 200);
  await context.clearCookies();

  await signIn();
  await page.waitForURL(origin + "/verify-authenticator");
  const pendingCookies = await context.cookies(fixture.api + "/sign-in/totp");
  const pending = pendingCookies.find((cookie) => cookie.name === "hrms_sign_in_totp");
  assert.equal(pending?.httpOnly, true);
  assert.equal(pending?.sameSite, "Lax");
  const before = await context.request.get(fixture.api + "/onboarding/profile");
  assert.equal(before.status(), 401);

  await page.getByRole("link", { name: "Use another method" }).click();
  for (const name of [/^Authenticator app/, /^Email verification/, /^SMS verification/, /^Recovery code/]) {
    await page.getByRole("link", { name }).waitFor();
  }
  await page.getByRole("link", { name: /^Passkey/ }).click();
  await page.waitForURL(origin + "/verify-authenticator/passkey");
  await cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled: false });
  const issued = page.waitForResponse((response) => response.url().endsWith("/passkey/options") && response.status() === 200);
  await page.getByRole("button", { name: "Continue with passkey" }).click();
  await issued;
  await page.waitForFunction(() => document.documentElement.dataset.passkeyPrompt === "started");
  await page.getByRole("link", { name: "Use another method" }).click();
  await page.waitForURL(origin + "/verify-authenticator/methods");
  await page.waitForFunction(() => document.documentElement.dataset.passkeyPrompt === "aborted");
  assert.equal((await context.request.get(fixture.api + "/sign-in/totp")).status(), 200);

  await cdp.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled: true });
  await page.getByRole("link", { name: /^Passkey/ }).waitFor();
  await page.getByRole("link", { name: /^Authenticator app/ }).waitFor();
  await page.getByRole("link", { name: /^Passkey/ }).click();
  await page.getByRole("button", { name: "Continue with passkey" }).click();
  await page.waitForURL(origin + "/overview");
  await page.getByRole("heading", { name: "Getting started", exact: true }).waitFor();

  const after = await context.request.get(fixture.api + "/onboarding/profile");
  assert.equal(after.status(), 200);
  assert.equal((await after.json()).data.email, email);
  const session = (await context.cookies(fixture.api + "/onboarding/profile"))
    .find((cookie) => cookie.name === "hrms_workspace_onboarding");
  assert.equal(session?.httpOnly, true);
  assert.equal(session?.sameSite, "Lax");
  assert.equal((await context.request.get(fixture.api + "/sign-in/totp")).status(), 401);

  await context.clearCookies();
  await signIn();
  await page.waitForURL(origin + "/verify-authenticator");
  await page.locator("#sign-in-authenticator-code").fill(await fixture.authenticatorCode(setup.manualKey));
  await page.getByRole("button", { name: "Verify and sign in" }).click();
  await page.waitForURL(origin + "/overview");
  await page.getByRole("heading", { name: "Getting started", exact: true }).waitFor();
  assert.equal((await context.request.get(fixture.api + "/sign-in/totp")).status(), 401);

  await context.clearCookies();
  const newEnrollment = await fixture.account(false);
  await page.goto(origin + "/sign-in");
  await page.getByLabel("Work email").fill(newEnrollment.email);
  await page.locator("#sign-in-password").fill(newEnrollment.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(origin + "/two-factor-required");
  await page.getByRole("link", { name: "Set up two-factor authentication" }).click();
  const newSetupResponse = page.waitForResponse((response) =>
    response.url().endsWith("/onboarding/totp/enrollment") && response.status() === 200
  );
  await page.getByRole("link", { name: /^Authenticator app/ }).click();
  const { data: newSetup } = await (await newSetupResponse).json();
  await page.locator("#authenticator-code").fill(await fixture.authenticatorCode(newSetup.manualKey));
  await page.getByRole("button", { name: "Verify and enable" }).click();
  await page.waitForURL(origin + "/onboarding/recovery-codes");
  await page.getByRole("checkbox", { name: "I've saved my recovery codes" }).check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.waitForURL(origin + "/overview");
  await page.getByRole("heading", { name: "Getting started", exact: true }).waitFor();
});
