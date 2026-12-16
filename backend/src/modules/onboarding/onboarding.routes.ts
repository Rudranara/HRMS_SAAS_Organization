import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { HTTP_STATUS } from "../../constants/http-status.js";
import { prisma } from "../../database/prisma.js";
import { ApiError } from "../../utils/api-error.js";
import { sendSuccess } from "../../utils/api-response.js";
import { onboardingCookie, onboardingCookieOptions, onboardingDigest } from "./onboarding-credential.js";
import totpEnrollmentRoutes from "./totp-enrollment.routes.js";
import passkeyEnrollmentRoutes from "./passkey-enrollment.routes.js";
import { profileAccessTokenSessionHash } from "./profile-access-token.js";
import { readProfileRefreshToken } from "./profile-refresh-token.js";
import { clearProfileTokenCookies, profileAccessCookie, profileRefreshCookie } from "./profile-token-cookies.js";

const router = Router();
router.use("/totp", totpEnrollmentRoutes);
router.use("/passkey", passkeyEnrollmentRoutes);
const workspaceRequest = z.object({
  name: z.string().trim().min(1).max(150).regex(/^[^\p{Cc}]+$/u),
  website: z.url({ protocol: /^https$/ }).max(2048).optional(),
  industry: z.string().trim().min(1).max(100).regex(/^[^\p{Cc}]+$/u),
  teamSize: z.enum(["1–10", "11–25", "26–50", "51–100", "101–250", "251–500", "501–1,000", "1,001–5,000", "5,001+"]),
  country: z.string().regex(/^[a-z]{2}$/i).transform((value) => value.toUpperCase()),
  timeZone: z.string().max(100).refine((timeZone) => {
    try { new Intl.DateTimeFormat("en", { timeZone }); return true; } catch { return false; }
  }),
  currency: z.string().regex(/^[A-Z]{3}$/),
}).strict();

function sessionRequired() {
  return new ApiError("Please sign in again to set up your workspace.", HTTP_STATUS.UNAUTHORIZED, undefined, { code: "ONBOARDING_SESSION_REQUIRED" });
}

function onboardingSessionHash(cookie: unknown) {
  if (typeof cookie === "string" && /^[A-Za-z0-9_-]{43}$/.test(cookie)) return onboardingDigest(cookie);
}

router.get("/support", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  sendSuccess(res, "Workspace support options.", { url: env.MAIL_HELP_URL ?? null });
});

router.get("/profile", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const authorization = req.get("Authorization");
  const refresh = readProfileRefreshToken(req.cookies[profileRefreshCookie]);
  const onboardingHash = onboardingSessionHash(req.cookies[onboardingCookie]);
  const usesAccessToken = authorization !== undefined || Boolean(refresh && (!onboardingHash || onboardingHash === refresh.sub));
  let sessionHash = onboardingHash;
  if (authorization !== undefined) {
    sessionHash = profileAccessTokenSessionHash(authorization);
  } else if (refresh && (!onboardingHash || onboardingHash === refresh.sub)) {
    const access: unknown = req.cookies[profileAccessCookie];
    sessionHash = typeof access === "string" && profileAccessTokenSessionHash(`Bearer ${access}`) === refresh.sub
      ? refresh.sub : undefined;
  }
  if (!sessionHash) throw sessionRequired();

  const profile = await prisma.signupPassword.findUnique({
    where: {
      onboardingTokenHash: sessionHash,
      // A signed access token has its own expiry. The short onboarding cookie still uses the database deadline.
      onboardingExpiresAt: usesAccessToken ? { not: null } : { gt: new Date() },
      detailsCompletedAt: { not: null },
    },
    select: {
      firstName: true, lastName: true, email: true,
      onboardingSetupOnly: true,
      organization: { select: { name: true, industry: true, country: true, timeZone: true, currency: true } },
      totpEnrollment: { select: { id: true } },
    },
  });
  if (!profile) throw sessionRequired();
  if (!profile.organization) {
    throw new ApiError("Complete workspace onboarding before accessing your dashboard.", HTTP_STATUS.FORBIDDEN,
      undefined, { code: "WORKSPACE_REQUIRED" });
  }
  if (!profile.totpEnrollment) {
    throw new ApiError("Set up two-factor authentication before accessing your dashboard.", HTTP_STATUS.FORBIDDEN,
      undefined, { code: "TWO_FACTOR_SETUP_REQUIRED" });
  }
  if (profile.onboardingSetupOnly) throw sessionRequired();

  sendSuccess(res, "Account profile.", {
    firstName: profile.firstName, lastName: profile.lastName, email: profile.email, organization: profile.organization,
  });
});

router.post("/logout", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.get("Origin") !== new URL(env.FRONTEND_URL).origin) {
    throw new ApiError("This request origin is not allowed.", HTTP_STATUS.FORBIDDEN);
  }

  const onboardingHash = onboardingSessionHash(req.cookies[onboardingCookie]);
  const sessionHash = onboardingHash ?? readProfileRefreshToken(req.cookies[profileRefreshCookie])?.sub;
  if (sessionHash) {
    await prisma.signupPassword.updateMany({
      where: { onboardingTokenHash: sessionHash },
      data: { onboardingTokenHash: null, onboardingExpiresAt: null },
    });
  }

  res.clearCookie(onboardingCookie, onboardingCookieOptions);
  clearProfileTokenCookies(res);
  sendSuccess(res, "Logged out.", null);
});

router.post("/workspace", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!req.is("application/json")) throw new ApiError("Submit the workspace details as JSON.", HTTP_STATUS.BAD_REQUEST);
  const token: unknown = req.cookies[onboardingCookie];
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw sessionRequired();
  const details = workspaceRequest.parse(req.body);
  const tokenHash = onboardingDigest(token);

  const { workspace, created } = await prisma.$transaction(async (tx) => {
    // Serialize workspace creation with retries and account credential changes.
    const [owner] = await tx.$queryRaw<{ email: string }[]>`
      SELECT email FROM signup_passwords WHERE onboardingTokenHash = ${tokenHash}
      AND onboardingExpiresAt > ${new Date()} AND detailsCompletedAt IS NOT NULL FOR UPDATE`;
    if (!owner) throw sessionRequired();

    const select = { id: true, name: true } as const;
    const existing = await tx.organization.findUnique({ where: { ownerEmail: owner.email }, select });
    if (existing) return { workspace: existing, created: false };

    const prefix = details.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "workspace";
    const workspace = await tx.organization.create({ data: { ...details, ownerEmail: owner.email, slug: `${prefix}-${randomUUID()}` }, select });
    return { workspace, created: true };
  });

  sendSuccess(res, "Your workspace is ready.", workspace, created ? HTTP_STATUS.CREATED : HTTP_STATUS.OK);
});

export default router;
