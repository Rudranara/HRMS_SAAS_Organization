import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { generateSecret, generateURI, verify } from "otplib";
import QRCode from "qrcode";
import { env } from "../../config/env.js";

const period = 30;
const settings = { algorithm: "sha1", digits: 6, period } as const;
const formatVersion = 1;
const nonceLength = 12;
const tagLength = 16;
const secretLength = 32; // 20 random bytes encoded as unpadded Base32.
const keyring = new Map(Object.entries(env.TOTP_ENCRYPTION_KEYS ?? {}));

export type SecretBinding = {
  accountEmail: string;
  enrollmentId: string;
  purpose: "pending" | "confirmed";
};

function associatedData(binding: SecretBinding) {
  return Buffer.from(JSON.stringify(["hrms-totp", formatVersion, binding.purpose, binding.accountEmail, binding.enrollmentId]));
}

export function totpConfigured() {
  return Boolean(env.TOTP_ACTIVE_KEY_ID);
}

export function newTotpSecret() {
  return generateSecret({ length: 20 });
}

export function encryptTotpSecret(secret: string, binding: SecretBinding) {
  const keyId = env.TOTP_ACTIVE_KEY_ID;
  const key = keyId && keyring.get(keyId);
  if (!keyId || !key || !/^[A-Z2-7]{32}$/.test(secret)) throw new Error("TOTP encryption unavailable");

  const nonce = randomBytes(nonceLength);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "hex"), nonce, { authTagLength: tagLength });
  cipher.setAAD(associatedData(binding));
  const ciphertext = Buffer.concat([cipher.update(secret, "ascii"), cipher.final()]);
  return { keyId, envelope: Buffer.concat([Buffer.from([formatVersion]), nonce, cipher.getAuthTag(), ciphertext]) };
}

export function decryptTotpSecret(envelope: Uint8Array, keyId: string, binding: SecretBinding) {
  const key = keyring.get(keyId);
  const tagStart = 1 + nonceLength;
  const bodyStart = tagStart + tagLength;
  if (!key || envelope[0] !== formatVersion || envelope.length !== bodyStart + secretLength) {
    throw new Error("TOTP decryption unavailable");
  }

  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "hex"), envelope.subarray(1, tagStart), { authTagLength: tagLength });
  decipher.setAAD(associatedData(binding));
  decipher.setAuthTag(envelope.subarray(tagStart, bodyStart));
  return Buffer.concat([decipher.update(envelope.subarray(bodyStart)), decipher.final()]).toString("ascii");
}

export async function matchedTotpStep(secret: string, code: string, now = Date.now()): Promise<bigint | null> {
  if (!/^[0-9]{6}$/.test(code)) return null;
  const epoch = Math.floor(now / 1000);
  const result = await verify({ ...settings, secret, token: code, epoch, epochTolerance: [period, 0] });
  return result.valid && "timeStep" in result ? BigInt(result.timeStep) : null;
}

export function authenticatorQr(secret: string, accountEmail: string) {
  const uri = generateURI({ ...settings, issuer: "HRMS Cloud", label: accountEmail, secret });
  return QRCode.toDataURL(uri, { type: "image/png", margin: 4, scale: 6, errorCorrectionLevel: "M" });
}
