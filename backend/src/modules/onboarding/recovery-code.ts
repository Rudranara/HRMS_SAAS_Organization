import { createHash } from "node:crypto";

export const recoveryCodeAlphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function hashRecoveryCode(enrollmentId: string, code: string) {
  return createHash("sha256").update(`hrms-recovery:${enrollmentId}:${code}`).digest("hex");
}
