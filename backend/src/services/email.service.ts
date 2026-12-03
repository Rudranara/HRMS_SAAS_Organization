import nodemailer from "nodemailer";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";

const transporter = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: env.SMTP_SECURE,
  requireTLS: !env.SMTP_SECURE,
  tls: { minVersion: "TLSv1.2", rejectUnauthorized: true },
  auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD },
  connectionTimeout: 15_000,
  greetingTimeout: 10_000,
  socketTimeout: 30_000,
  dnsTimeout: 10_000,
  disableFileAccess: true,
  disableUrlAccess: true,
});

export type EmailMessage = {
  to: string;
  subject: string;
  inlineImages?: { filename: string; cid: string; contentType: string; content: Buffer }[];
} & ({ text: string; html?: string } | { text?: string; html: string });

const safeErrorCodes = new Set([
  "EAUTH", "ECONNECTION", "EDNS", "EENVELOPE", "EMESSAGE", "ESOCKET",
  "ETIMEDOUT", "ETLS", "ECONNREFUSED", "ECONNRESET", "ENOTFOUND",
]);

function logSmtpFailure(message: string, error: unknown, log = logger): void {
  const code = typeof error === "object" && error !== null && "code" in error
    ? error.code
    : undefined;
  const responseCode = typeof error === "object" && error !== null && "responseCode" in error
    ? error.responseCode
    : undefined;

  log.error({
    code: typeof code === "string" && safeErrorCodes.has(code) ? code : "UNKNOWN",
    responseCode: typeof responseCode === "number" && Number.isInteger(responseCode)
      && responseCode >= 400 && responseCode <= 599 ? responseCode : undefined,
  }, message);
}

export async function verifySmtpConnection(): Promise<void> {
  try {
    await transporter.verify();
  } catch (error) {
    logSmtpFailure("SMTP connection verification failed", error);
    throw new Error("SMTP connection verification failed.");
  }
}

export class EmailDeliveryError extends Error {
  constructor(public readonly outcome: "failed" | "unconfirmed") {
    super("SMTP delivery failed.");
    this.name = "EmailDeliveryError";
  }
}

function deliveryOutcome(error: unknown): EmailDeliveryError["outcome"] {
  if (typeof error !== "object" || error === null) return "unconfirmed";
  if ("responseCode" in error && typeof error.responseCode === "number" && error.responseCode >= 400) {
    return "failed";
  }
  if ("code" in error && ["EAUTH", "EDNS", "EENVELOPE", "ETLS", "ECONNREFUSED", "ENOTFOUND"].includes(String(error.code))) {
    return "failed";
  }
  if ("command" in error && typeof error.command === "string" && /^(?:CONN|EHLO|HELO|STARTTLS|AUTH|MAIL FROM|RCPT TO)\b/i.test(error.command)) {
    return "failed";
  }
  return "unconfirmed";
}

export async function sendEmail({ to, subject, text, html, inlineImages }: EmailMessage, log = logger): Promise<void> {
  try {
    const requestId: unknown = log.bindings().requestId;
    const result = await transporter.sendMail({
      from: { name: env.MAIL_FROM_NAME, address: env.MAIL_FROM_EMAIL },
      to,
      subject,
      text,
      html,
      attachments: inlineImages,
      headers: typeof requestId === "string" && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(requestId)
        ? { "X-Request-ID": requestId }
        : undefined,
    });
    if (!result.accepted.some((recipient) => String(recipient).toLowerCase() === to.toLowerCase())) {
      throw new EmailDeliveryError("failed");
    }
  } catch (error) {
    const outcome = error instanceof EmailDeliveryError ? error.outcome : deliveryOutcome(error);
    logSmtpFailure("SMTP delivery failed", error, log);
    throw new EmailDeliveryError(outcome);
  }
}
