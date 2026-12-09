import { env } from "../../config/env.js";
import { createAccountEmail, escapeHtml } from "../../services/account-email.template.js";

const timeZone = "Asia/Kolkata";
const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone });
const timeFormat = new Intl.DateTimeFormat("en-US", { timeStyle: "short", timeZone });

const browsers = [
  [/\bEdg(?:A|iOS)?\//, "Edge"],
  [/\b(?:Chrome|CriOS)\//, "Chrome"],
  [/\b(?:Firefox|FxiOS)\//, "Firefox"],
  [/\bSafari\//, "Safari"],
] as const;

const operatingSystems = [
  [/\b(?:iPhone|iPad|iPod)\b/, "iOS"],
  [/\bAndroid\b/, "Android"],
  [/\bWindows\b/, "Windows"],
  [/\bMacintosh\b/, "macOS"],
  [/\bCrOS\b/, "ChromeOS"],
  [/\bLinux\b/, "Linux"],
] as const;

export function createSignInCodeEmail({ email, code, requestedAt, expiresAt, userAgent }: {
  email: string;
  code: string;
  requestedAt: Date;
  expiresAt: Date;
  userAgent?: string;
}) {
  const heading = "Your sign-in verification code";
  const intro = "Enter the verification code below to continue signing in to your HRMS Cloud account.";
  const expiry = `This code expires at ${timeFormat.format(expiresAt)} IST. For your security, do not share this code with anyone.`;
  const detailsHeading = "Sign-in details";
  const safetyHeading = "Didn't request this code?";
  const safetyMessage = "If you didn't attempt to sign in, do not share this code.";
  const securityUrl = new URL("/forgot-password", env.FRONTEND_URL).href;
  const agent = userAgent ?? "";
  const browser = browsers.find(([pattern]) => pattern.test(agent))?.[1];
  const operatingSystem = operatingSystems.find(([pattern]) => pattern.test(agent))?.[1];
  const device = [browser, operatingSystem].filter(Boolean).join(" on ") || "Unavailable";
  const details = [
    ["Date and time", `${dateFormat.format(requestedAt)}, ${timeFormat.format(requestedAt)} IST`],
    ["Device", device],
    ["Approximate location", "Unavailable"],
  ] as const;
  const detailsHtml = details.map(([label, value]) =>
    `<p style="margin:0 0 4px;font-size:12px;line-height:17px;"><strong style="font-weight:600;">${label}:</strong> ${escapeHtml(value)}</p>`,
  ).join("");

  return createAccountEmail({
    email,
    subject: `${heading} | HRMS Cloud`,
    heading,
    reason: "as an essential email regarding your account security.",
    bodyText: [
      intro, "", code, "", expiry, "", detailsHeading,
      ...details.map(([label, value]) => `${label}: ${value}`),
      "", safetyHeading, safetyMessage, `Review your account security: ${securityUrl}`,
    ],
    bodyHtml: `<p style="margin:0;color:#606060;font-size:15px;line-height:22px;">${intro}</p>
              <p style="margin:15px 0 0;font-size:38px;line-height:45px;font-weight:700;">${escapeHtml(code)}</p>
              <p style="margin:15px 0 0;color:#666666;font-size:12px;line-height:18px;">${escapeHtml(expiry)}</p>
              <h2 style="margin:30px 0 10px;font-size:15px;line-height:20px;font-weight:700;">${detailsHeading}</h2>
              ${detailsHtml}
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr><td style="padding-top:25px;border-bottom:1px solid #ededed;font-size:0;line-height:0;">&nbsp;</td></tr>
              </table>
              <h2 style="margin:30px 0 9px;font-size:15px;line-height:20px;font-weight:700;">${escapeHtml(safetyHeading)}</h2>
              <p style="margin:0;color:#606060;font-size:13px;line-height:19px;">${escapeHtml(safetyMessage)} We recommend <a href="${escapeHtml(securityUrl)}" style="color:#006b56;text-decoration:underline;">reviewing your account security</a>.</p>`,
  });
}
