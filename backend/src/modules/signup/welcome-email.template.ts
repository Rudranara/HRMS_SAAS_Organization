import { env } from "../../config/env.js";
import { createAccountEmail, escapeHtml } from "../../services/account-email.template.js";
import type { EmailMessage } from "../../services/email.service.js";

export function createWelcomeEmail(email: string, firstName: string): EmailMessage {
  const heading = "Welcome to HRMS Cloud";
  const greeting = `Hi ${firstName},`;
  const created = "Your My Attendance account has been successfully created.";
  const introduction = "Your profile is ready for the next step in HRMS Cloud.";
  const helpHeading = "Need help getting started?";
  const signInUrl = new URL("/sign-in", env.FRONTEND_URL).href;
  const helpUrl = env.MAIL_HELP_URL;
  const helpFallback = "Contact your organization’s HRMS administrator for help getting started.";
  const helpText = helpUrl ? `Visit our Help Center for guidance, resources and answers to common questions: ${helpUrl}` : helpFallback;
  const helpHtml = helpUrl
    ? `Visit our <a href="${escapeHtml(helpUrl)}" style="color:#006b56;text-decoration:underline;">Help Center</a> for guidance, resources and answers to common questions.`
    : helpFallback;

  return createAccountEmail({
    email,
    subject: heading,
    heading,
    reason: "because a HRMS Cloud account was created using this email address.",
    bodyText: [greeting, "", created, introduction, "", `Get started: ${signInUrl}`, "", helpHeading, helpText],
    bodyHtml: `<p style="margin:0 0 9px;font-size:15px;line-height:22px;">${escapeHtml(greeting)}</p>
              <p style="margin:0 0 9px;font-size:15px;line-height:22px;">${created}</p>
              <p style="margin:0 0 14px;font-size:15px;line-height:22px;">${introduction}</p>
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr><td bgcolor="#007f66" style="border-radius:6px;">
                  <a href="${escapeHtml(signInUrl)}" style="display:inline-block;border:1px solid #007f66;border-radius:6px;padding:10px 21px;color:#ffffff;font-size:13px;line-height:18px;text-decoration:none;">Get started</a>
                </td></tr>
              </table>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr><td style="padding-top:28px;border-bottom:1px solid #ededed;font-size:0;line-height:0;">&nbsp;</td></tr>
              </table>
              <h2 style="margin:30px 0 9px;font-size:15px;line-height:20px;font-weight:700;">${helpHeading}</h2>
              <p style="margin:0;color:#606060;font-size:13px;line-height:19px;">${helpHtml}</p>`,
  });
}
