import { createHash, createHmac, randomBytes } from "node:crypto";
import { Router, type Request, type RequestHandler, type Response } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { prisma } from "../../database/prisma.js";
import { redisKey, sendBoundedRedisCommand } from "../../database/redis.js";
import { Prisma } from "../../generated/prisma/client.js";
import { googleSignInLimiter, googleSignupLimiter } from "../../middleware/rate-limit.middleware.js";
import { ApiError } from "../../utils/api-error.js";
import { sendSuccess } from "../../utils/api-response.js";
import { registrationCookie, registrationCookieOptions } from "../email-verification/registration-credential.js";
import { onboardingCookie, onboardingCookieOptions } from "../onboarding/onboarding-credential.js";
import { clearProfileTokenCookies, profileRefreshCookie } from "../onboarding/profile-token-cookies.js";
import { setPasskeyEnrollmentGrant } from "../onboarding/passkey-enrollment-grant.js";
import { beginGoogleSignIn, signInTotpCookie, signInTotpCookieOptions } from "../sign-in/sign-in-totp.js";
import { issueSignupDetailsCredential, signupDetailsCookie } from "../signup/signup-details-credential.js";
import { exchangeGoogleCode, googleConfiguration, googleUnavailable } from "./google-oidc.js";

const router = Router();
const frontend = new URL(env.FRONTEND_URL).origin;
const browserCookie = "hrms_google_signup";
const lifetimeMs = 10 * 60_000;
const opaqueToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const oauthState = z.string().regex(/^(?:sign-in(?:-more-options)?\.)?[A-Za-z0-9_-]{43}$/);
const entrySchema = z.enum(["signup", "more-options", "sign-in", "sign-in-more-options"]);
type Entry = z.infer<typeof entrySchema>;
const entryPaths = {
  signup: "/sign-up", "more-options": "/sign-up/more-options",
  "sign-in": "/sign-in", "sign-in-more-options": "/sign-in/more-options",
} satisfies Record<Entry, string>;
const cookieOptions = { ...registrationCookieOptions, path: `${env.API_PREFIX.replace(/\/+$/, "")}/auth/google` };
const headingName = z.string().trim().min(1).max(100).regex(/^[^\p{Cc}]+$/u);
const accountSelect = { email: true, detailsCompletedAt: true } as const;

function bind(purpose: "redis" | "pkce" | "nonce", state: string, browser: string) {
  return createHmac("sha256", Buffer.from(env.EMAIL_OTP_HASH_KEY, "hex"))
    .update(`hrms:google-signup:${purpose}:v1\0${state}:${browser}`).digest("base64url");
}

function transactionKey(state: string, browser: string) {
  return redisKey("session", `google-signup:${bind("redis", state, browser)}`);
}

async function redisCommand(args: string[]) {
  try {
    return await sendBoundedRedisCommand<string | null>(args, 1000);
  } catch {
    throw googleUnavailable();
  }
}

function googleStatus(entry: Entry, result: string) {
  return `${frontend}${entryPaths[entry]}#google=${result}`;
}

function findGoogleAccount(googleSubject: Uint8Array<ArrayBuffer>) {
  return prisma.signupPassword.findUnique({ where: { googleSubject }, select: accountSelect });
}

async function findOrCreateAccount(identity: Awaited<ReturnType<typeof exchangeGoogleCode>>) {
  const existing = await findGoogleAccount(identity.subject);
  if (existing) return existing;

  try {
    return await prisma.signupPassword.create({
      data: {
        googleSubject: identity.subject,
        email: identity.email,
        firstName: headingName.safeParse(identity.givenName).data,
        lastName: headingName.safeParse(identity.familyName).data,
      },
      select: accountSelect,
    });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
    // A concurrent callback can create the same subject. A different subject or a password
    // account owning this email must go through a separate authenticated linking flow.
    return findGoogleAccount(identity.subject);
  }
}

router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});

const requireFrontendOrigin: RequestHandler = (req, _res, next) => {
  if (req.get("Origin") !== frontend) throw new ApiError("This request origin is not allowed.", 403);
  next();
};

async function startGoogleAuthorization(req: Request, res: Response, entry: Entry) {
  const { clientId, redirectUri } = googleConfiguration();

  const browser = opaqueToken.safeParse(req.cookies[browserCookie]).data ?? randomBytes(32).toString("base64url");
  const state = `${entry.startsWith("sign-in") ? `${entry}.` : ""}${randomBytes(32).toString("base64url")}`;
  const saved = await redisCommand(["SET", transactionKey(state, browser), entry, "PX", String(lifetimeMs), "NX"]);
  if (saved !== "OK") throw googleUnavailable();

  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: "openid email profile",
    state, nonce: bind("nonce", state, browser), prompt: "select_account",
    code_challenge: createHash("sha256").update(bind("pkce", state, browser)).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  res.cookie(browserCookie, browser, { ...cookieOptions, maxAge: lifetimeMs });
  sendSuccess(res, "Google authorization is ready.", { authorizationUrl: url.href });
}

router.post("/signup", requireFrontendOrigin, googleSignupLimiter, (req, res) => {
  return startGoogleAuthorization(req, res, req.query.entry === "more-options" ? "more-options" : "signup");
});

router.post("/sign-in", requireFrontendOrigin, googleSignInLimiter, (req, res) => {
  return startGoogleAuthorization(req, res, req.query.entry === "more-options" ? "sign-in-more-options" : "sign-in");
});

router.get("/callback", async (req, res) => {
  const state = oauthState.safeParse(req.query.state).data;
  const browser = opaqueToken.safeParse(req.cookies[browserCookie]).data;
  // The prefix is only a local error destination when the transaction is unavailable.
  const fallbackEntry = state?.startsWith("sign-in-more-options.") ? "sign-in-more-options"
    : state?.startsWith("sign-in.") ? "sign-in" : "signup";
  if (!state || !browser) return res.redirect(303, googleStatus(fallbackEntry, "expired"));

  let entry: Entry = fallbackEntry;
  try {
    const raw = await redisCommand(["GETDEL", transactionKey(state, browser)]);
    const transactionEntry = entrySchema.safeParse(raw).data;
    if (!transactionEntry) return res.redirect(303, googleStatus(entry, "expired"));
    entry = transactionEntry;
    if (req.query.error === "access_denied") return res.redirect(303, googleStatus(entry, "cancelled"));
    const code = z.string().regex(/^[\x21-\x7e]{1,2048}$/).safeParse(req.query.code).data;
    if (!code || req.query.error !== undefined) return res.redirect(303, googleStatus(entry, "failed"));

    const identity = await exchangeGoogleCode(code, bind("pkce", state, browser), bind("nonce", state, browser));
    const isSignIn = entry.startsWith("sign-in");
    const account = isSignIn ? await findGoogleAccount(identity.subject) : await findOrCreateAccount(identity);
    if (!account) return res.redirect(303, googleStatus(entry, isSignIn ? "unlinked" : "existing"));

    res.clearCookie(registrationCookie, registrationCookieOptions);
    if (!account.detailsCompletedAt) {
      const details = issueSignupDetailsCredential(new Date());
      const saved = await prisma.signupPassword.updateMany({
        where: { email: account.email, googleSubject: identity.subject, detailsCompletedAt: null },
        data: { detailsTokenHash: details.hash, detailsTokenExpiresAt: details.expiresAt },
      });
      if (saved.count === 1) {
        res.clearCookie(onboardingCookie, onboardingCookieOptions);
        if (req.cookies[profileRefreshCookie] !== undefined) clearProfileTokenCookies(res);
        res.clearCookie(signInTotpCookie, signInTotpCookieOptions);
        res.cookie(signupDetailsCookie, details.token, { ...registrationCookieOptions, expires: details.expiresAt });
        return res.redirect(303, `${frontend}/sign-up/personal-details`);
      }
    }

    const result = await beginGoogleSignIn(account.email, identity.subject);
    res.clearCookie(signupDetailsCookie, registrationCookieOptions);
    if (result.pending) {
      res.clearCookie(onboardingCookie, onboardingCookieOptions);
      if (req.cookies[profileRefreshCookie] !== undefined) clearProfileTokenCookies(res);
      res.cookie(signInTotpCookie, result.pending.token, { ...signInTotpCookieOptions, maxAge: result.pending.maxAge });
      return res.redirect(303, `${frontend}/verify-authenticator`);
    }

    res.clearCookie(signInTotpCookie, signInTotpCookieOptions);
    if (req.cookies[profileRefreshCookie] !== undefined) clearProfileTokenCookies(res);
    res.cookie(onboardingCookie, result.onboarding.token, {
      ...onboardingCookieOptions, expires: result.onboarding.data.onboardingExpiresAt,
    });
    await setPasskeyEnrollmentGrant(res, result.onboarding, "primary");
    return res.redirect(303, `${frontend}${result.next === "onboarding" ? "/onboarding" : "/two-factor-required"}`);
  } catch (error) {
    if (error instanceof ApiError && error.feedback?.code === "GOOGLE_EMAIL_UNVERIFIED") {
      return res.redirect(303, googleStatus(entry, "email"));
    }
    if (error instanceof ApiError && error.feedback?.code === "GOOGLE_IDENTITY_INVALID") {
      return res.redirect(303, googleStatus(entry, "identity"));
    }
    logger.warn({ event: "google_auth_callback_failed", requestId: res.getHeader("X-Request-ID") }, "Google authentication did not complete");
    return res.redirect(303, googleStatus(entry, "failed"));
  }
});

export default router;
