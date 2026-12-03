import { createAccountEmail, escapeHtml } from "../../services/account-email.template.js";
import type { EmailMessage } from "../../services/email.service.js";

export function createVerificationEmail(email: string, code: string, lifetimeMinutes: number): EmailMessage {
  const introduction = "Enter the verification code below to verify your email address and continue creating your HRMS Cloud account.";
  const expiry = `This code expires within ${lifetimeMinutes} minutes and can only be used once.`;
  const safetyHeading = "Didn't request this code?";
  const safetyMessage = "If you didn't request to create a HRMS Cloud account, you can safely ignore this email.";

  return createAccountEmail({
    email,
    subject: "Verify your HRMS Cloud email address",
    heading: "Verify your email address",
    reason: "because this email address was used to start creating a HRMS Cloud account.",
    bodyText: [introduction, "", code, "", expiry, "", safetyHeading, safetyMessage],
    bodyHtml: `<p style="margin:0;color:#606060;font-size:15px;line-height:22px;">${introduction}</p>
              <p style="margin:15px 0 0;font-size:38px;line-height:45px;font-weight:700;letter-spacing:0.5px;">${escapeHtml(code)}</p>
              <p style="margin:15px 0 0;color:#666666;font-size:12px;line-height:18px;">${expiry}</p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr><td style="padding-top:28px;border-bottom:1px solid #ededed;font-size:0;line-height:0;">&nbsp;</td></tr>
              </table>
              <h2 style="margin:30px 0 9px;font-size:15px;line-height:20px;font-weight:700;">${escapeHtml(safetyHeading)}</h2>
              <p style="margin:0;color:#606060;font-size:13px;line-height:19px;">${safetyMessage}</p>`,
  });
}
