import { isIP } from "node:net";
import { env } from "../../config/env.js";
import { createAccountEmail, escapeHtml } from "../../services/account-email.template.js";

const indiaStandardTime = "Asia/Kolkata";
const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: indiaStandardTime });
const timeFormat = new Intl.DateTimeFormat("en-US", { timeStyle: "short", timeZone: indiaStandardTime });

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

export function createPasswordResetSuccessEmail({ email, resetAt, userAgent, ip }: {
  email: string;
  resetAt: Date;
  userAgent?: string;
  ip?: string;
}) {
  const heading = "Your password has been reset";
  const intro = "The password for your HRMS Cloud account has been successfully reset.";
  const confirmation = "If you made this change, no further action is required.";
  const detailsHeading = "Password reset details";
  const safetyHeading = "Didn't reset your password?";
  const safety = "If you didn't make this change, your account may be at risk. Recover access to your account and review your security settings immediately.";
  const recoveryUrl = new URL("/forgot-password", env.FRONTEND_URL).href;
  const ipAddress = ip?.replace(/^::ffff:/i, "");
  const browser = browsers.find(([pattern]) => pattern.test(userAgent ?? ""))?.[1];
  const operatingSystem = operatingSystems.find(([pattern]) => pattern.test(userAgent ?? ""))?.[1];
  const device = [browser, operatingSystem].filter(Boolean).join(" on ") || "Unavailable";
  const details = [
    ["Date and time", `${dateFormat.format(resetAt)}, ${timeFormat.format(resetAt)} IST`],
    ["Device", device],
    ["Approximate location", "Unavailable"],
    ["IP address", ipAddress && isIP(ipAddress) ? ipAddress : (ip && isIP(ip) ? ip : "Unavailable")],
  ] as const;
  const detailsHtml = details.map(([label, detail]) =>
    `<p style="margin:0 0 4px;font-size:12px;line-height:17px;"><strong style="font-weight:600;">${label}:</strong> ${escapeHtml(detail)}</p>`,
  ).join("");

  return createAccountEmail({
    email,
    subject: `${heading} | HRMS Cloud`,
    heading,
    reason: "as an essential email regarding your account security.",
    bodyText: [intro, "", confirmation, "", detailsHeading, ...details.map(([label, detail]) => `${label}: ${detail}`),
      "", safetyHeading, safety, `Recover your account: ${recoveryUrl}`],
    bodyHtml: `<p style="margin:0;color:#606060;font-size:15px;line-height:22px;">${intro}</p>
              <p style="margin:15px 0 0;color:#666666;font-size:12px;line-height:18px;">${confirmation}</p>
              <h2 style="margin:30px 0 10px;font-size:15px;line-height:20px;font-weight:700;">${detailsHeading}</h2>
              ${detailsHtml}
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr><td style="padding-top:25px;border-bottom:1px solid #ededed;font-size:0;line-height:0;">&nbsp;</td></tr>
              </table>
              <h2 style="margin:30px 0 9px;font-size:15px;line-height:20px;font-weight:700;">${escapeHtml(safetyHeading)}</h2>
              <p style="margin:0 0 25px;color:#606060;font-size:13px;line-height:19px;">${safety}</p>
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr><td bgcolor="#007f66" style="border-radius:6px;">
                  <a href="${escapeHtml(recoveryUrl)}" style="display:inline-block;border:1px solid #007f66;border-radius:6px;padding:10px 21px;color:#ffffff;font-size:13px;line-height:18px;text-decoration:none;">Recover your account</a>
                </td></tr>
              </table>`,
  });
}
