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

export function createTotpEnabledEmail({ email, enabledAt, userAgent = "" }: {
  email: string;
  enabledAt: Date;
  userAgent?: string;
}) {
  const heading = "Two-factor authentication has been enabled";
  const intro = "Two-factor authentication is now enabled for your HRMS Cloud account, providing an additional layer of protection against unauthorized access.";
  const reminder = "Keep your recovery codes in a secure place. You may need them if you lose access to your authentication method.";
  const detailsHeading = "Authentication details";
  const safetyHeading = "Didn't make this change?";
  const safety = "If you didn't enable two-factor authentication, your account may be at risk. Review your account activity and security settings immediately. If you can no longer access your account, contact our support team.";
  const securityUrl = new URL("/forgot-password", env.FRONTEND_URL).href;
  const browser = browsers.find(([pattern]) => pattern.test(userAgent))?.[1];
  const os = operatingSystems.find(([pattern]) => pattern.test(userAgent))?.[1];
  const details = [
    ["Authentication method", "Authenticator app"],
    ["Enabled On", `${dateFormat.format(enabledAt)}, ${timeFormat.format(enabledAt)} IST`],
    ["Device", [browser, os].filter(Boolean).join(" on ") || "Unavailable"],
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
    bodyText: [intro, "", reminder, "", detailsHeading, ...details.map(([label, value]) => `${label}: ${value}`),
      "", safetyHeading, safety, `Secure your account: ${securityUrl}`],
    bodyHtml: `<p style="margin:0;font-size:15px;line-height:22px;">${intro}</p>
              <p style="margin:10px 0 0;font-size:15px;line-height:22px;">${reminder}</p>
              <h2 style="margin:30px 0 10px;font-size:15px;line-height:20px;font-weight:700;">${detailsHeading}</h2>
              ${detailsHtml}
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr><td style="padding-top:25px;border-bottom:1px solid #ededed;font-size:0;line-height:0;">&nbsp;</td></tr>
              </table>
              <h2 style="margin:30px 0 9px;font-size:15px;line-height:20px;font-weight:700;">${escapeHtml(safetyHeading)}</h2>
              <p style="margin:0 0 25px;color:#606060;font-size:13px;line-height:19px;">${escapeHtml(safety)}</p>
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr><td bgcolor="#007f66" style="border-radius:6px;">
                  <a href="${escapeHtml(securityUrl)}" style="display:inline-block;border:1px solid #007f66;border-radius:6px;padding:10px 21px;color:#ffffff;font-size:13px;line-height:18px;text-decoration:none;">Secure your account</a>
                </td></tr>
              </table>`,
  });
}
