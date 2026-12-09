import { z } from "zod";
import { env } from "../../config/env.js";

const endpoint = "https://sms.digitalsms.net/api/v3/sendsms";
const otpPlaceholder = "{#var#}";
const approvedTemplate = "Dear user, your One Time Password (OTP) for login to MyAttendance (by MAISON) is {#var#}. Please do not share this OTP with anyone. It is valid for 10 minutes.";

const settings = z.object({
  SMS_PROVIDER: z.literal("digitalsms"),
  SMS_API_URL: z.literal(endpoint),
  // Digital SMS tokens can include a pipe in addition to the usual Bearer token characters.
  SMS_API_TOKEN: z.string().regex(/^[A-Za-z0-9._~+/=|-]+$/),
  SMS_SENDER_ID: z.literal("MTINPL"),
  SMS_ENTITY_ID: z.string().regex(/^\d+$/),
  SMS_DLT_TEMPLATE_ID: z.string().regex(/^\d+$/),
  SMS_DLT_TEMPLATE: z.literal(approvedTemplate),
  SMS_OTP_HASH_KEY: z.string().regex(/^(?!0{64}$)[a-f\d]{64}$/i),
}).superRefine((config, context) => {
  const hashKey = config.SMS_OTP_HASH_KEY.toLowerCase();
  if ([env.EMAIL_OTP_HASH_KEY, ...Object.values(env.TOTP_ENCRYPTION_KEYS ?? {})]
    .some((key) => key.toLowerCase() === hashKey)) {
    context.addIssue({ code: "custom", path: ["SMS_OTP_HASH_KEY"], message: "Use a dedicated SMS OTP hash key." });
  }
});

export type SmsSubmission = "submitted" | "uncertain" | "failed";

export function validateDigitalSmsSettings() {
  return settings.safeParse(env);
}

export function digitalSmsConfiguration() {
  if (env.SMS_LIVE_ENABLED !== "true") return null;
  const validated = validateDigitalSmsSettings();
  if (!validated.success) return null;
  const {
    SMS_API_URL, SMS_API_TOKEN, SMS_SENDER_ID, SMS_ENTITY_ID, SMS_DLT_TEMPLATE_ID,
    SMS_DLT_TEMPLATE, SMS_OTP_HASH_KEY,
  } = validated.data;

  return {
    url: SMS_API_URL,
    token: SMS_API_TOKEN,
    senderId: SMS_SENDER_ID,
    entityId: SMS_ENTITY_ID,
    templateId: SMS_DLT_TEMPLATE_ID,
    template: SMS_DLT_TEMPLATE,
    hashKey: SMS_OTP_HASH_KEY,
  };
}

export async function submitDigitalSms(
  config: NonNullable<ReturnType<typeof digitalSmsConfiguration>>,
  recipient: string,
  code: string,
  transport: typeof fetch = fetch,
): Promise<SmsSubmission> {
  try {
    const response = await transport(config.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${config.token}`,
      },
      body: JSON.stringify({
        recipient,
        sender_id: config.senderId,
        entity_id: config.entityId,
        type: "transactional",
        dlt_template_id: config.templateId,
        message: config.template.replace(otpPlaceholder, code),
      }),
      signal: AbortSignal.timeout(10_000),
      redirect: "error",
    });

    if (!response.ok) {
      await response.body?.cancel();
      return response.status >= 500 || response.status === 408 ? "uncertain" : "failed";
    }

    // The response schema is unverified. A non-empty 2xx response only indicates submission.
    const reader = response.body?.getReader();
    if (!reader) return "uncertain";
    try {
      const decoder = new TextDecoder();
      let bytesRead = 0;
      while (bytesRead < 16_384) {
        const { done, value } = await reader.read();
        if (done) return decoder.decode().trim() ? "submitted" : "uncertain";
        if (decoder.decode(value, { stream: true }).trim()) return "submitted";
        bytesRead += value.byteLength;
      }
      return "uncertain";
    } finally {
      await reader.cancel();
    }
  } catch {
    // A timeout or interrupted connection does not establish whether the provider accepted the request.
    return "uncertain";
  }
}
