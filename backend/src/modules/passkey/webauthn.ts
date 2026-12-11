import type { Request } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/api-error.js";

const frontend = new URL(env.FRONTEND_URL);
export const expectedOrigin = frontend.origin;
export const rpID = frontend.hostname;
export const rpName = "HRMS Cloud";

export function requirePasskeyOrigin(req: Request) {
  if (!req.is("application/json") || req.get("Origin") !== expectedOrigin) {
    throw new ApiError("This request origin or format is not allowed.", 403);
  }
  if (frontend.protocol !== "https:" && !(env.NODE_ENV !== "production" && frontend.protocol === "http:" && rpID === "localhost")) {
    throw new ApiError("Passkeys are unavailable on this origin.", 503);
  }
}

function base64url(maxBytes: number) {
  return z.string().min(1).max(Math.ceil(maxBytes * 4 / 3)).regex(/^[A-Za-z0-9_-]+$/).refine((value) => {
    const bytes = Buffer.from(value, "base64url");
    return bytes.length > 0 && bytes.length <= maxBytes && bytes.toString("base64url") === value;
  }, "Expected canonical base64url");
}

const transport = z.enum(["ble", "cable", "hybrid", "internal", "nfc", "smart-card", "usb"]);
const common = {
  id: base64url(1023),
  rawId: base64url(1023),
  type: z.literal("public-key"),
  authenticatorAttachment: z.enum(["platform", "cross-platform"]).optional(),
  clientExtensionResults: z.object({}),
};
const ceremonyId = z.string().regex(/^[A-Za-z0-9_-]{32}$/);

export const authenticationAssertion = z.strictObject({
  ceremonyId,
  response: z.strictObject({
    ...common,
    response: z.strictObject({
      clientDataJSON: base64url(4096),
      authenticatorData: base64url(8192),
      signature: base64url(8192),
      userHandle: base64url(64).nullish(),
    }).transform(({ userHandle, ...response }) => ({ ...response, userHandle: userHandle ?? undefined })),
  }),
});

export const registrationAttestation = z.strictObject({
  ceremonyId,
  response: z.strictObject({
    ...common,
    response: z.strictObject({
      clientDataJSON: base64url(4096),
      attestationObject: base64url(65_535),
      transports: z.array(transport).max(16).optional(),
      authenticatorData: base64url(8192).optional(),
      publicKey: base64url(8192).optional(),
      publicKeyAlgorithm: z.number().int().optional(),
    }),
  }),
});

export function credentialId(response: { id: string; rawId: string; response: { clientDataJSON: string } }) {
  if (response.id !== response.rawId) throw invalidPasskey();
  try {
    const clientData: unknown = JSON.parse(Buffer.from(response.response.clientDataJSON, "base64url").toString("utf8"));
    if (!clientData || typeof clientData !== "object" ||
        ("crossOrigin" in clientData && clientData.crossOrigin !== false) || "topOrigin" in clientData) {
      throw invalidPasskey();
    }
  } catch {
    throw invalidPasskey();
  }
  return Buffer.from(response.id, "base64url");
}

export function passkeyTransports(value: unknown) {
  if (!Array.isArray(value)) return undefined;
  const result = z.array(transport).max(16).safeParse(value);
  return result.success ? result.data : undefined;
}

export function invalidPasskey() {
  return new ApiError("Could not verify this passkey. Try again or use another method.", 422, undefined, {
    code: "PASSKEY_INVALID",
  });
}
