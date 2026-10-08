import crypto from "node:crypto";

export const DEV_SESSION_TTL = 60 * 60 * 1000;

export function getDevLoginCodeHash(): string | null {
  const code = process.env.DEV_LOGIN_CODE;
  return code ? crypto.createHash("sha256").update(code).digest("hex") : null;
}

export function matchesDevLoginCode(code: string, expectedHash: string): boolean {
  const submittedHash = crypto.createHash("sha256").update(code).digest();
  return crypto.timingSafeEqual(submittedHash, Buffer.from(expectedHash, "hex"));
}

export function isDevSessionValid(codeHash: string | undefined): boolean {
  if (codeHash === undefined) return true;
  const currentHash = getDevLoginCodeHash();
  return currentHash !== null && currentHash === codeHash;
}
