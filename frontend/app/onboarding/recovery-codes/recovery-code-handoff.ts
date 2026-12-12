let pendingCodes: string[] | undefined;

export function prepareRecoveryCodes(codes: string[]) {
  pendingCodes = codes;
}

export function hasRecoveryCodes() {
  return Boolean(pendingCodes?.length);
}

export function takeRecoveryCodes() {
  const codes = pendingCodes;
  pendingCodes = undefined;
  return codes;
}
