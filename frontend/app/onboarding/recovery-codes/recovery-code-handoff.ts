let pendingCodes: string[] | undefined;
let completed = false;

export function prepareRecoveryCodes(codes: string[]) {
  pendingCodes = codes;
  completed = false;
}

export function hasRecoveryCodes() {
  return Boolean(pendingCodes?.length);
}

export function markRecoverySetupComplete() {
  completed = true;
}

export function isRecoverySetupComplete() {
  return completed;
}

export function takeRecoveryCodes() {
  const codes = pendingCodes;
  pendingCodes = undefined;
  return codes;
}
