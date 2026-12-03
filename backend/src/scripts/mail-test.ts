import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { sendEmail, verifySmtpConnection } from "../services/email.service.js";

async function main(): Promise<void> {
  if (env.NODE_ENV !== "development" || env.SMTP_HOST.toLowerCase() !== "sandbox.smtp.mailtrap.io") {
    logger.error("mail:test requires development mode and the Mailtrap Sandbox SMTP host");
    process.exitCode = 1;
    return;
  }

  await verifySmtpConnection();
  logger.info("Mailtrap Sandbox SMTP connection verified");

  await sendEmail({
    to: "mailtrap-test@example.com",
    subject: "Organization HRMS SMTP test",
    text: "The Organization HRMS backend sent this SMTP test message.",
    html: "<p>The Organization HRMS backend sent this SMTP test message.</p>",
  });
  logger.info("Mailtrap Sandbox accepted one test email");
}

void main().catch(() => {
  process.exitCode = 1;
});
