export function safeRequestPath(url: string): string {
  const path = url.split("?", 1)[0] ?? "";
  return path.replace(/(\/(?:signup|password-reset)\/email\/)\/*[^/]+.*$/i, (_match, prefix: string) => {
    const action = /\/(resend|verify)$/i.exec(path)?.[1];
    return `${prefix}:challenge${action ? `/${action}` : ""}`;
  });
}
