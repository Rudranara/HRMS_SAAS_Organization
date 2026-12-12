import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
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

test("Chromium completes signup and workspace onboarding before registering and using a passkey", { timeout: 120_000 }, async (t) => {
  const email = `onboarding-${randomUUID()}@example.com`;
  const password = "Mango!Pass2026Cloud";
  const turnstileToken = `isolated-signup-${randomUUID()}`;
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
   await page.goto(origin + "/dashboard");
  await page.getByRole("link", { name: "Sign in to view your dashboard" }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Dashboard", exact: true }).count(), 0);
  await page.goto(origin + "/verify-authenticator/passkey");
  await page.getByRole("link", { name: "Sign in again" }).waitFor();
  assert.ok(await page.getByRole("button", { name: "Continue with passkey" }).isDisabled());

  const authenticatorOnly = await fixture.account();
  await page.goto(origin + "/sign-in");
  await page.getByLabel("Work email").fill(authenticatorOnly.email);
  await page.locator("#sign-in-password").fill(authenticatorOnly.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("link", { name: "Use another method" }).click();
  for (const name of [/^Authenticator app/, /^Email verification/, /^SMS verification/, /^Recovery code/]) {
    await page.getByRole("link", { name }).waitFor();
  }
  assert.equal(await page.getByRole("link", { name: /^Passkey/ }).count(), 0);
  await context.clearCookies();

  await page.goto(origin + "/onboarding/passkey");
  await page.getByRole("link", { name: "Sign in again" }).waitFor();
  assert.ok(await page.getByRole("button", { name: "Create passkey" }).isDisabled());
  await page.goto(origin + "/sign-up");
  await page.getByLabel("Business email").fill(email);
  await page.locator('label[for="accept-terms"]').first().click();
  await page.getByRole("button", { name: "Verify you are human" }).click();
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
  await page.getByPlaceholder("First name").fill("Passkey");
  await page.getByPlaceholder("Last name").fill("Onboarding");
  await page.locator('input[name="phoneNumber"]').fill("+919876543210");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(origin + "/sign-up/success");

  const signupCookies = await context.cookies(fixture.api + "/onboarding/passkey/status");
  const signupProof = signupCookies.find((cookie) => cookie.name === "hrms_passkey_enrollment");
  const onboarding = signupCookies.find((cookie) => cookie.name === "hrms_workspace_onboarding");
  assert.ok(signupProof?.httpOnly);
  assert.ok(onboarding && Math.abs(signupProof.expires - onboarding.expires) < 1);
  assert.equal((await context.request.get(fixture.api + "/onboarding/passkey/status")).status(), 403);

  // Move the server clock beyond the old ten-minute signup credential.
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 11 * 60_000 });
  await page.getByRole("link", { name: "Get started" }).click();
  await page.locator("#organization-name").fill("Passkey Test Workspace");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByText("IT & Software", { exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.getByRole("heading", { name: "Your workspace is ready" }).waitFor();
  await page.getByRole("link", { name: "Continue", exact: true }).click();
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
  await page.goto(origin + "/dashboard");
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
  await page.waitForURL(origin + "/onboarding/success");
  assert.equal((await context.request.get(fixture.api + "/onboarding/profile")).status(), 401);
  assert.equal((await context.request.get(fixture.api + "/sign-in/totp")).status(), 401);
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
  await page.waitForURL(origin + "/dashboard");
  await page.getByRole("heading", { name: "Dashboard", exact: true }).waitFor();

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
  await page.waitForURL(origin + "/dashboard");
  await page.getByRole("heading", { name: "Dashboard", exact: true }).waitFor();
  assert.equal((await context.request.get(fixture.api + "/sign-in/totp")).status(), 401);
});
