import { randomUUID } from "node:crypto";
import { loadDepartmentReview, saveDepartmentReview } from "./department-review.js";
import { Router, type Request, type Response } from "express";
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
import { completeAttendanceSetup, loadWorkSchedules, saveWorkSchedules } from "./work-schedules.js";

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

async function requireWorkspaceProfile(req: Request) {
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
      organization: { select: { id: true, name: true, industry: true, country: true, timeZone: true, currency: true, departmentReviewVersion: true, departmentsReviewed: true, designationReviewVersion: true, employmentTypeReviewVersion: true, setupStatus: true, workScheduleVersion: true, attendanceSetupCompleted: true } },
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
  return { ...profile, organization: profile.organization };
}

router.get("/profile", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const profile = await requireWorkspaceProfile(req);

  sendSuccess(res, "Account profile.", {
    firstName: profile.firstName, lastName: profile.lastName, email: profile.email, organization: profile.organization,
  });
});

const textField = (max: number) => z.string().trim().min(1).max(max);
const workLocationRequest = z.object({
  name: textField(120),
  branch: z.string().trim().max(120),
  details: z.object({
    type: z.enum(["Branch office", "Call centre", "Construction site", "Co-working space", "Distribution centre",
      "Educational facility", "Factory", "Head office", "Warehouse", "Other"]),
    country: z.string().regex(/^[A-Z]{2}$/),
    addressLine1: textField(160), addressLine2: z.string().trim().max(160),
    city: textField(120), state: z.string().trim().max(120), postalCode: z.string().trim().max(20),
    timeZone: workspaceRequest.shape.timeZone,
  }).refine((d) => d.country !== "IN" || (d.state.length > 0 && /^[1-9]\d{5}$/.test(d.postalCode)),
    "Select a state and enter a valid PIN code."),
});
const locationFields = { id: true, name: true, branch: true, details: true } as const;

router.get("/profile/work-locations", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const { organization } = await requireWorkspaceProfile(req);
  const rows = await prisma.workLocation.findMany({
    where: { organizationId: organization.id }, select: locationFields, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  sendSuccess(res, "Work locations.", rows);
});

async function requireWorkspaceWrite(req: Request, res: Response) {
  res.setHeader("Cache-Control", "no-store");
  if (req.get("Origin") !== new URL(env.FRONTEND_URL).origin) throw new ApiError("This request origin is not allowed.", HTTP_STATUS.FORBIDDEN);
  return requireWorkspaceProfile(req);
}

async function locationWriteContext(req: Request, res: Response) {
  return (await requireWorkspaceWrite(req, res)).organization.id;
}

router.get("/profile/work-schedules", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const { organization, email } = await requireWorkspaceProfile(req);
  sendSuccess(res, "Work schedules loaded.", await loadWorkSchedules(organization.id, email));
});

router.put("/profile/work-schedules", async (req, res) => {
  const { organization, email } = await requireWorkspaceWrite(req, res);
  if (!req.is("application/json")) throw new ApiError("Submit work schedules as JSON.", HTTP_STATUS.BAD_REQUEST);
  sendSuccess(res, "Work schedules saved.", await saveWorkSchedules(organization.id, email, req.body));
});

router.put("/profile/attendance-setup", async (req, res) => {
  const { organization, email } = await requireWorkspaceWrite(req, res);
  if (!req.is("application/json")) throw new ApiError("Submit attendance setup as JSON.", HTTP_STATUS.BAD_REQUEST);
  sendSuccess(res, "Attendance setup saved.", await completeAttendanceSetup(organization.id, email, req.body));
});

const branchFields = { id: true, name: true, code: true } as const;
router.post("/profile/organization-setup", async (req, res) => {
  const id = await locationWriteContext(req, res);
  const progress = await prisma.$transaction(async (tx) => {
    const row = await tx.organization.findUniqueOrThrow({ where: { id }, select: {
      departmentsReviewed: true, designationReviewVersion: true, employmentTypeReviewVersion: true,
      _count: { select: { workLocations: true } },
    } });
    const complete = row._count.workLocations > 0 && row.departmentsReviewed && row.designationReviewVersion > 0 && row.employmentTypeReviewVersion > 0;
    return tx.organization.update({ where: { id }, data: { setupStatus: complete ? "COMPLETE" : "IN_PROGRESS" },
      select: { setupStatus: true, departmentsReviewed: true, designationReviewVersion: true, employmentTypeReviewVersion: true } });
  });
  sendSuccess(res, "Organization setup saved.", progress);
});
for (const kind of ["departments", "designations", "employmentTypes"] as const) {
router.get(`/profile/${kind}`, async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const { organization } = await requireWorkspaceProfile(req);
  sendSuccess(res, "Review loaded.", await loadDepartmentReview(organization, kind));
});

router.put(`/profile/${kind}`, async (req, res) => {
  const organizationId = await locationWriteContext(req, res);
  if (!req.is("application/json")) throw new ApiError(`Submit ${kind} as JSON.`, HTTP_STATUS.BAD_REQUEST);
  sendSuccess(res, "Review saved.", await saveDepartmentReview(organizationId, req.body, kind));
});
}
const branchRequest = z.object({
  name: textField(120), code: z.string().trim().max(120),
  locationIds: z.array(z.uuid()).transform((ids) => [...new Set(ids)]),
});

router.get("/profile/branches", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const { organization } = await requireWorkspaceProfile(req);
  const branches = await prisma.branch.findMany({ where: { organizationId: organization.id }, select: branchFields,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  sendSuccess(res, "Branches.", branches);
});

async function saveBranch(req: Request, res: Response) {
  const organizationId = await locationWriteContext(req, res);
  const id = req.method === "PUT" ? z.uuid().parse(req.params.id) : undefined;
  if (!req.is("application/json")) throw new ApiError("Submit the branch as JSON.", HTTP_STATUS.BAD_REQUEST);
  const { name, code, locationIds } = branchRequest.parse(req.body);
  try {
    const branch = await prisma.$transaction(async (tx) => {
      if (id) {
        const [previous] = await tx.$queryRaw<{ name: string }[]>`SELECT name FROM branches WHERE id = ${id} AND organizationId = ${organizationId} FOR UPDATE`;
        if (!previous) throw new ApiError("Branch not found.", HTTP_STATUS.NOT_FOUND);
        await tx.workLocation.updateMany({ where: { organizationId, branch: previous.name }, data: { branch: "" } });
      }
      const saved = id
        ? await tx.branch.update({ where: { organizationId, id }, data: { name, code }, select: branchFields })
        : await tx.branch.create({ data: { organizationId, name, code }, select: branchFields });
      if (locationIds.length) {
        const assigned = await tx.workLocation.updateMany({ where: { organizationId, id: { in: locationIds } }, data: { branch: name } });
        if (assigned.count !== locationIds.length) throw new ApiError("A selected work location is unavailable.", HTTP_STATUS.BAD_REQUEST);
      }
      return saved;
    });
    sendSuccess(res, id ? "Branch updated." : "Branch added.", branch, id ? HTTP_STATUS.OK : HTTP_STATUS.CREATED);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "P2002") {
      throw new ApiError("That branch name is already in use.", HTTP_STATUS.CONFLICT);
    }
    throw error;
  }
}
router.post("/profile/branches", saveBranch);
router.put("/profile/branches/:id", saveBranch);
router.delete("/profile/branches/:id", async (req, res) => {
  const organizationId = await locationWriteContext(req, res);
  const id = z.uuid().parse(req.params.id);
  await prisma.$transaction(async (tx) => {
    const [branch] = await tx.$queryRaw<{ name: string }[]>`SELECT name FROM branches WHERE id = ${id} AND organizationId = ${organizationId} FOR UPDATE`;
    if (!branch) return;
    await tx.workLocation.updateMany({ where: { organizationId, branch: branch.name }, data: { branch: "" } });
    await tx.branch.delete({ where: { organizationId, id } });
  });
  res.sendStatus(HTTP_STATUS.NO_CONTENT);
});

async function saveLocation(req: Request, res: Response) {
  const organizationId = await locationWriteContext(req, res);
  if (!req.is("application/json")) throw new ApiError("Submit the location as JSON.", HTTP_STATUS.BAD_REQUEST);
  const location = workLocationRequest.parse(req.body);
  const id = req.method === "PUT" ? z.uuid().parse(req.params.id) : undefined;
  try {
    const row = id
      ? await prisma.workLocation.update({ where: { id, organizationId }, data: location, select: locationFields })
      : await prisma.workLocation.create({ data: { ...location, organizationId }, select: locationFields });
    sendSuccess(res, id ? "Work location updated." : "Work location added.", row, id ? HTTP_STATUS.OK : HTTP_STATUS.CREATED);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "P2002") {
      throw new ApiError("That location name is already in use.", HTTP_STATUS.CONFLICT);
    }
    if (error instanceof Error && "code" in error && error.code === "P2025") {
      throw new ApiError("Work location not found.", HTTP_STATUS.NOT_FOUND);
    }
    throw error;
  }
}
router.post("/profile/work-locations", saveLocation);
router.put("/profile/work-locations/:id", saveLocation);
router.delete("/profile/work-locations/:id", async (req, res) => {
  const organizationId = await locationWriteContext(req, res);
  const id = z.uuid().parse(req.params.id);
  await prisma.workLocation.deleteMany({ where: { id, organizationId } });
  res.sendStatus(HTTP_STATUS.NO_CONTENT);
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
