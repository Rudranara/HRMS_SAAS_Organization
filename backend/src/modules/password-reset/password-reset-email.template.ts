import { createAccountEmail, escapeHtml } from "../../services/account-email.template.js";

export function createPasswordResetEmail(email: string, code: string, lifetimeMinutes: number) {
  const heading = "Reset your password";
  const intro = "We received a request to reset your HRMS Cloud account password. Enter the verification code below to continue.";
  const expiry = `This code expires in ${lifetimeMinutes} minutes. For your security, do not share this code with anyone.`;
  const safetyHeading = "Didn't request a password reset?";
  const safety = "If you didn't request a password reset, you can ignore this email. Your password will remain unchanged unless the reset process is completed.";

  return createAccountEmail({
    email,
    subject: "Reset your HRMS Cloud password",
    heading,
    reason: "as an essential email regarding your account security.",
    bodyText: [intro, "", code, "", expiry, "", safetyHeading, safety],
    bodyHtml: `<p style="margin:0;color:#606060;font-size:15px;line-height:22px;">${intro}</p>
              <p style="margin:15px 0 0;font-size:38px;line-height:45px;font-weight:700;letter-spacing:0.5px;">${escapeHtml(code)}</p>
              <p style="margin:15px 0 0;color:#666666;font-size:12px;line-height:18px;">${expiry}</p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr><td style="padding-top:28px;border-bottom:1px solid #ededed;font-size:0;line-height:0;">&nbsp;</td></tr>
              </table>
              <h2 style="margin:30px 0 9px;font-size:15px;line-height:20px;font-weight:700;">${escapeHtml(safetyHeading)}</h2>
              <p style="margin:0;color:#606060;font-size:13px;line-height:19px;">${safety}</p>`,
  });
}
