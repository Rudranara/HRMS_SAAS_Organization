import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { after, test } from "node:test";
import { isoCBOR } from "@simplewebauthn/server/helpers";
import { startPasskeyFixture } from "./passkey-fixture.mjs";

const origin = "http://localhost:3001";
const fixture = await startPasskeyFixture(origin);
after(() => fixture.close());
const signInPath = "/sign-in/totp";
const registerPath = "/onboarding/passkey";
const credentialsPath = `${signInPath}/passkey`;
const discoveryPath = "/sign-in/passkey";
const hash = (input) => createHash("sha256").update(input).digest();

async function request(path, cookie, body, requestOrigin = origin) {
  const response = await fetch(fixture.api + path, {
    method: body ? "POST" : "GET",
    headers: { Origin: requestOrigin, ...(cookie && { Cookie: cookie }), ...(body && { "Content-Type": "application/json" }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  const cookies = response.headers.getSetCookie().map((value) => value.split(";")[0]);
  return { status: response.status, cookies, ...await response.json() };
}

async function pending(owner, next) {
  const result = await request("/sign-in", null, { email: owner.email, password: owner.password, continue: next });
  assert.equal(result.status, 200);
  assert.equal(result.data.next, "verify-authenticator");
  return result.cookies.find((cookie) => cookie.startsWith("hrms_sign_in_totp="));
}

function authenticator(idLength = 32) {
  const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const id = randomBytes(idLength);
  const { x, y } = keys.publicKey.export({ format: "jwk" });
  const publicKey = isoCBOR.encode(new Map([
    [1, 2], [3, -7], [-1, 1], [-2, Buffer.from(x, "base64url")], [-3, Buffer.from(y, "base64url")],
  ]));
  const common = {
    id: id.toString("base64url"), rawId: id.toString("base64url"), type: "public-key", clientExtensionResults: {},
  };
  const clientData = (type, challenge, targetOrigin = origin) => Buffer.from(JSON.stringify({ type, challenge, origin: targetOrigin }));
  function authData(rpID, flags, counter) {
    const header = Buffer.alloc(37);
    hash(rpID).copy(header);
    header[32] = flags;
    header.writeUInt32BE(counter, 33);
    return header;
  }
  return {
    registration(options, flags = 0x45) {
      const idSize = Buffer.alloc(2);
      idSize.writeUInt16BE(id.length);
      const auth = Buffer.concat([authData(options.rp.id, flags, 0), Buffer.alloc(16), idSize, id, publicKey]);
      const attestation = isoCBOR.encode(new Map([["fmt", "none"], ["attStmt", new Map()], ["authData", auth]]));
      return { ...common, response: {
        clientDataJSON: clientData("webauthn.create", options.challenge).toString("base64url"),
        attestationObject: Buffer.from(attestation).toString("base64url"),
        transports: ["internal", "hybrid"],
      } };
    },
    assertion(options, { counter = 0, flags = 5, rp = options.rpId, challenge = options.challenge,
      signedOrigin = origin, signatureValid = true, userHandle } = {}) {
      const data = clientData("webauthn.get", challenge, signedOrigin);
      const auth = authData(rp, flags, counter);
      const signature = sign("sha256", Buffer.concat([auth, hash(data)]), keys.privateKey);
      return { ...common, response: {
        clientDataJSON: data.toString("base64url"),
        authenticatorData: auth.toString("base64url"),
        signature: (signatureValid ? signature : Buffer.alloc(signature.length)).toString("base64url"),
        ...(userHandle && { userHandle }),
      } };
    },
  };
}

async function authorizeEnrollment(owner, existing) {
  const login = await request("/sign-in", null, { email: owner.email, password: owner.password, continue: "passkey" });
  assert.equal(login.status, 200);
  if (login.data.next === "passkey") return login.cookies.join("; ");
  const pending = login.cookies.find((cookie) => cookie.startsWith("hrms_sign_in_totp="));
  assert.ok(pending);
  const result = existing
    ? await verify(pending, await options(pending), existing)
    : await request(signInPath, pending, { code: await owner.code() });
  assert.equal(result.status, 200, JSON.stringify(result));
  assert.equal(result.data.next, "passkey");
  assert.ok(result.cookies.some((cookie) => cookie.startsWith("hrms_passkey_enrollment=")));
  return result.cookies.join("; ");
}

async function enroll(owner, device, { flags, existing } = {}) {
  const cookie = await authorizeEnrollment(owner, existing);
  const start = await request(registerPath + "/options", cookie, {});
  assert.equal(start.status, 200, JSON.stringify(start));
  assert.equal(start.data.options.authenticatorSelection.userVerification, "required");
  const { ceremonyId, options } = start.data;
  const response = device.registration(options, flags);
  const complete = await request(registerPath + "/verify", cookie, { ceremonyId, response });
  assert.equal(complete.status, 201, JSON.stringify(complete));
  return { cookie, ceremonyId, response, options };
}

async function options(cookie) {
  const result = await request(credentialsPath + "/options", cookie, {});
  assert.equal(result.status, 200, JSON.stringify(result));
  return result.data;
}

function verify(cookie, data, device, variants) {
  return request(credentialsPath + "/verify", cookie, {
    ceremonyId: data.ceremonyId, response: device.assertion(data.options, variants),
  });
}

async function discover(cookie) {
  const result = await request(discoveryPath + "/options", cookie, {});
  assert.equal(result.status, 200);
  assert.equal(result.data.options.userVerification, "required");
  assert.equal(result.data.options.allowCredentials?.length ?? 0, 0);
  return { ...result.data, cookie: result.cookies.find((value) => value.startsWith("hrms_passwordless_passkey=")) };
}

function verifyDiscovery(attempt, device, variants, cookie = attempt.cookie) {
  return request(discoveryPath + "/verify", cookie, {
    ceremonyId: attempt.ceremonyId, response: device.assertion(attempt.options, variants),
  });
}

test("initial enrollment needs recent primary proof and a workspace but can start without TOTP", async () => {
  const owner = await fixture.account(false);
  const bare = `hrms_workspace_onboarding=${owner.onboarding}`;
  assert.equal((await request(registerPath + "/options", null, {})).status, 401);
  assert.equal((await request(registerPath + "/options", `hrms_workspace_onboarding=${"a".repeat(43)}`, {})).status, 401);
  const expired = await fixture.account(false);
  const expiredCookies = await authorizeEnrollment(expired);
  await fixture.prisma.signupPassword.update({
    where: { email: expired.email }, data: { onboardingExpiresAt: new Date(0) },
  });
  assert.equal((await request(registerPath + "/status", expiredCookies)).status, 401);
  assert.equal((await request(registerPath + "/options", expiredCookies, {})).status, 401);
  assert.equal((await request(registerPath + "/options", bare, {})).code, "PASSKEY_REAUTH_REQUIRED");

  const incomplete = await fixture.account(false, false);
  const setup = await request("/sign-in", null, { email: incomplete.email, password: incomplete.password, continue: "passkey" });
  assert.equal(setup.status, 200);
  assert.equal(setup.data.next, "onboarding");
  const noWorkspace = setup.cookies.join("; ");
  assert.equal((await request("/onboarding/profile", noWorkspace)).code, "WORKSPACE_REQUIRED");
  assert.equal((await request(registerPath + "/options", noWorkspace, {})).code, "PASSKEY_WORKSPACE_REQUIRED");
  const other = await fixture.account(false);
  const otherGrant = (await authorizeEnrollment(other)).split("; ").find((value) => value.startsWith("hrms_passkey_enrollment="));
  assert.equal((await request(registerPath + "/options", bare + "; " + otherGrant, {})).code, "PASSKEY_REAUTH_REQUIRED");

  const device = authenticator(1023);
  const first = await enroll(owner, device);
  assert.equal((await request(registerPath + "/verify", first.cookie, {
    ceremonyId: first.ceremonyId, response: first.response,
  })).code, "PASSKEY_REAUTH_REQUIRED");
  assert.equal(await fixture.prisma.signupTotpEnrollment.count({ where: { accountEmail: owner.email } }), 0);

  const incompleteSignIn = await request("/sign-in", null, { email: owner.email, password: owner.password });
  assert.equal(incompleteSignIn.data.next, "two-factor-required");
  const setupSession = incompleteSignIn.cookies.find((value) => value.startsWith("hrms_workspace_onboarding="));
  assert.equal((await request("/onboarding/profile", setupSession)).code, "TWO_FACTOR_SETUP_REQUIRED");
  const enrollment = await request("/onboarding/totp/enrollment", setupSession, { action: "start" });
  assert.equal(enrollment.status, 200);
  const grant = enrollment.cookies.find((value) => value.startsWith("hrms_totp_enrollment="));
  const confirmed = await request("/onboarding/totp/enrollment/confirm", `${setupSession}; ${grant}`, {
    enrollmentId: enrollment.data.enrollmentId, code: await fixture.authenticatorCode(enrollment.data.manualKey, -30),
  });
  assert.equal(confirmed.status, 200);
  assert.equal((await request("/onboarding/profile", setupSession)).status, 401);

  await fixture.prisma.signupTotpEnrollment.update({
    where: { accountEmail: owner.email }, data: { requiresPasskeyVerification: true },
  });
  const signedIn = await pending(owner);
  assert.deepEqual((await request(signInPath, signedIn)).data, { passkeyOnly: false, hasPasskey: true });
  assert.equal((await request("/onboarding/profile", signedIn)).status, 401);
  assert.equal((await request(signInPath + "/sms", signedIn)).status, 200);
  for (const route of ["/totp/email/send", "/totp/email/verify", "/totp/sms/send", "/totp/sms/verify", "/totp/recovery-code"]) {
    const result = await request("/sign-in" + route, signedIn, {});
    assert.equal(result.status, 422, route);
    assert.ok(!result.cookies.some((value) => value.startsWith("hrms_workspace_onboarding=")));
  }
  const confirmation = await request(signInPath, signedIn, { code: await fixture.authenticatorCode(enrollment.data.manualKey) });
  assert.equal(confirmation.status, 200);
  assert.equal(confirmation.data?.next, undefined);
  assert.ok(confirmation.cookies.includes("hrms_sign_in_totp="));
  assert.equal((await request(signInPath, signedIn)).status, 401);
  const verifiedCookie = confirmation.cookies.find((cookie) => cookie.startsWith("hrms_workspace_onboarding="));
  assert.equal((await request("/onboarding/profile", verifiedCookie)).status, 200);
  assert.equal((await request("/onboarding/profile", setupSession)).status, 401);
  const recovery = await request(signInPath + "/recovery-code", await pending(owner), { code: confirmed.data.recoveryCodes[0] });
  assert.equal(recovery.status, 200);

  const backup = authenticator();
  const second = await enroll(owner, backup, { existing: device });
  assert.equal(second.options.user.id, first.options.user.id);
  assert.equal(second.options.excludeCredentials[0].id, first.response.id);
  const saved = await fixture.prisma.passkeyCredential.findMany({ where: { accountEmail: owner.email } });
  assert.equal(saved.length, 2);
  assert.ok(saved.some((row) => row.credentialId.byteLength === 1023));
});

test("discoverable passkeys sign in the selected account and respect workspace and signup status", async () => {
  const alice = await fixture.account();
  const bob = await fixture.account();
  const aliceDevice = authenticator();
  const aliceBackup = authenticator();
  const bobDevice = authenticator();
  const first = await enroll(alice, aliceDevice);
  const backup = await enroll(alice, aliceBackup, { existing: aliceDevice });
  const other = await enroll(bob, bobDevice);
  assert.equal(first.options.user.id, backup.options.user.id);

  for (const [owner, device, registration] of [[alice, aliceBackup, backup], [bob, bobDevice, other]]) {
    const result = await verifyDiscovery(await discover(), device, { userHandle: registration.options.user.id });
    assert.equal(result.status, 200, JSON.stringify(result));
    const session = result.cookies.find((value) => value.startsWith("hrms_workspace_onboarding="));
    assert.equal((await request("/onboarding/profile", session)).data.email, owner.email);
  }

  await fixture.prisma.signupTotpEnrollment.delete({ where: { accountEmail: alice.email } });
  const requiresSetup = await verifyDiscovery(await discover(), aliceBackup, { userHandle: backup.options.user.id });
  assert.equal(requiresSetup.status, 200);
  assert.equal(requiresSetup.data.next, "two-factor-required");
  const setupCookie = requiresSetup.cookies.find((value) => value.startsWith("hrms_workspace_onboarding="));
  assert.equal((await request("/onboarding/profile", setupCookie)).code, "TWO_FACTOR_SETUP_REQUIRED");
  assert.equal((await request("/onboarding/totp/status", setupCookie)).data.state, "not_started");

  await fixture.prisma.organization.delete({ where: { ownerEmail: bob.email } });
  const resume = await verifyDiscovery(await discover(), bobDevice, { userHandle: other.options.user.id });
  assert.equal(resume.status, 200);
  assert.equal(resume.data.next, "onboarding");
  const resumeCookie = resume.cookies.find((value) => value.startsWith("hrms_workspace_onboarding="));
  assert.equal((await request("/onboarding/profile", resumeCookie)).code, "WORKSPACE_REQUIRED");

  await fixture.prisma.signupPassword.update({ where: { email: bob.email }, data: { detailsCompletedAt: null } });
  const inactive = await verifyDiscovery(await discover(), bobDevice, { userHandle: other.options.user.id });
  assert.equal(inactive.code, "PASSKEY_INVALID");
  assert.ok(!inactive.cookies.some((value) => value.startsWith("hrms_workspace_onboarding=")));
});

test("discoverable verification rejects invalid assertions, foreign sessions, expiry and replay", async () => {
  const owner = await fixture.account();
  const device = authenticator();
  const registration = await enroll(owner, device);
  const userHandle = registration.options.user.id;

  for (const variants of [
    { userHandle: undefined }, { userHandle: randomBytes(32).toString("base64url") },
    { signatureValid: false }, { flags: 1 }, { flags: 4 }, { rp: "example.com" }, { signedOrigin: "http://localhost:3002" },
  ]) {
    const result = await verifyDiscovery(await discover(), device, { userHandle, ...variants });
    assert.equal(result.code, "PASSKEY_INVALID");
    assert.ok(!result.cookies.some((value) => value.startsWith("hrms_workspace_onboarding=")));
  }
  const unknown = await verifyDiscovery(await discover(), authenticator(), { userHandle });
  assert.equal(unknown.code, "PASSKEY_INVALID");
  const wrongOrigin = await request(discoveryPath + "/options", null, {}, "http://localhost:3002");
  assert.equal(wrongOrigin.status, 403);
  const attempt = await discover();
  const other = await discover();
  const wrongBrowser = await verifyDiscovery(attempt, device, { userHandle }, other.cookie);
  assert.equal(wrongBrowser.status, 410);
  const directPost = await request(discoveryPath + "/verify", attempt.cookie, {
    ceremonyId: attempt.ceremonyId, response: device.assertion(attempt.options, { userHandle }),
  }, "http://localhost:3002");
  assert.equal(directPost.status, 403);
  const submissions = await Promise.all([
    verifyDiscovery(attempt, device, { userHandle, counter: 1 }),
    verifyDiscovery(attempt, device, { userHandle, counter: 1 }),
  ]);
  assert.equal(submissions.filter((result) => result.status === 200).length, 1);
  assert.equal((await verifyDiscovery(attempt, device, { userHandle, counter: 2 })).status, 410);
  const expired = await discover();
  await fixture.redis.pExpire(fixture.passwordlessKey(expired.cookie), 1);
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.equal((await verifyDiscovery(expired, device, { userHandle, counter: 2 })).status, 410);

  const revoked = await discover();
  await fixture.prisma.passkeyCredential.deleteMany({ where: { accountEmail: owner.email } });
  assert.equal((await verifyDiscovery(revoked, device, { userHandle })).code, "PASSKEY_INVALID");
});

test("passkey completion issues the existing session and rotates the pending cookie", async () => {
  const owner = await fixture.account();
  const device = authenticator();
  const registration = await enroll(owner, device);
  const cookie = await pending(owner, "authenticator");
  assert.equal((await request("/onboarding/profile", cookie)).status, 401);
  const data = await options(cookie);
  assert.equal(data.options.userVerification, "required");
  const result = await verify(cookie, data, device, { counter: 1, userHandle: registration.options.user.id });
  assert.equal(result.status, 200, JSON.stringify(result));
  assert.equal(result.data.next, "authenticator");
  assert.ok(result.cookies.includes("hrms_sign_in_totp="));
  const session = result.cookies.find((value) => value.startsWith("hrms_workspace_onboarding="));
  assert.equal((await request("/onboarding/profile", session)).data.email, owner.email);
  assert.equal((await verify(cookie, data, device, { counter: 2 })).status, 401);
  const updated = await fixture.prisma.passkeyCredential.findFirst({ where: { accountEmail: owner.email } });
  assert.equal(updated.counter, 1);
  assert.ok(updated.lastUsedAt instanceof Date);
});

test("assertions reject wrong cryptographic inputs, missing presence and verification, and retire on failure", async () => {
  const owner = await fixture.account();
  const device = authenticator();
  await enroll(owner, device);
  const cookie = await pending(owner);
  for (const variants of [{ signatureValid: false }, { rp: "example.com" }, { signedOrigin: "http://localhost:3002" },
    { challenge: "wrong-challenge" }, { flags: 1 }, { flags: 4 }, { userHandle: randomBytes(32).toString("base64url") }]) {
    const data = await options(cookie);
    const rejected = await verify(cookie, data, device, variants);
    assert.equal(rejected.code, "PASSKEY_INVALID");
    assert.ok(!rejected.cookies.some((value) => value.startsWith("hrms_workspace_onboarding=")));
    if (variants.signatureValid === false) assert.equal((await verify(cookie, data, device)).status, 410);
  }
  assert.equal((await request(credentialsPath + "/options", cookie, {}, "http://localhost:3002")).status, 403);
});

test("challenge replacement, expiry, and ownership are enforced", async () => {
  const owner = await fixture.account();
  const other = await fixture.account();
  const device = authenticator();
  const otherDevice = authenticator();
  await enroll(owner, device);
  await enroll(other, otherDevice);
  const cookie = await pending(owner);
  const old = await options(cookie);
  const current = await options(cookie);
  assert.equal((await verify(cookie, old, device)).status, 410);
  assert.equal((await verify(cookie, current, otherDevice)).code, "PASSKEY_INVALID");
  const expiring = await options(cookie);
  const key = await fixture.pendingKey(cookie);
  const parent = JSON.parse(await fixture.redis.get(key));
  parent.passkey.expiresAt = 0;
  await fixture.redis.set(key, JSON.stringify(parent), { KEEPTTL: true });
  assert.equal((await verify(cookie, expiring, device)).status, 410);
  await fixture.redis.del(key);
  assert.equal((await verify(cookie, expiring, device)).status, 401);
  const absent = await fixture.account();
  const absentCookie = await pending(absent);
  assert.deepEqual((await request(signInPath, absentCookie)).data, { passkeyOnly: false, hasPasskey: false });
  assert.equal((await request(credentialsPath + "/options", absentCookie, {})).code, "PASSKEY_UNAVAILABLE");
});

test("only one concurrent factor completes and synced zero-counter passkeys retain backup state", async () => {
  const owner = await fixture.account();
  const device = authenticator();
  await enroll(owner, device, { flags: 0x4d });
  const cookie = await pending(owner);
  const data = await options(cookie);
  const results = await Promise.all([
    verify(cookie, data, device, { flags: 0x1d }),
    verify(cookie, data, device, { flags: 0x1d }),
    request(signInPath + "/recovery-code", cookie, { code: fixture.recoveryCode }),
  ]);
  assert.equal(results.filter((result) => result.status === 200).length, 1);
  const syncedCookie = await pending(owner);
  assert.equal((await verify(syncedCookie, await options(syncedCookie), device, { flags: 0x1d })).status, 200);
  const record = await fixture.prisma.passkeyCredential.findFirst({ where: { accountEmail: owner.email } });
  assert.equal(record.counter, 0);
  assert.equal(record.deviceType, "MULTI_DEVICE");
  assert.equal(record.backedUp, true);

  const counterCookie = await pending(owner);
  assert.equal((await verify(counterCookie, await options(counterCookie), device, { flags: 0x1d, counter: 3 })).status, 200);
  const regression = await pending(owner);
  assert.equal((await verify(regression, await options(regression), device, { flags: 0x1d, counter: 2 })).code, "PASSKEY_INVALID");
  assert.equal((await verify(regression, await options(regression), device, { flags: 5, counter: 4 })).code, "PASSKEY_INVALID");
  assert.equal((await verify(regression, await options(regression), device, { flags: 0x1d, counter: 0xffffffff })).status, 200);
  const maximum = await fixture.prisma.passkeyCredential.findFirst({ where: { accountEmail: owner.email } });
  assert.equal(maximum.counter, 0xffffffff);
});
