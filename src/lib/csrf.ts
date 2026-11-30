import { NextRequest } from "next/server";

export function verifyCsrfRequest(req: NextRequest): boolean {
  const headerToken = req.headers.get("x-csrf-token");
  const cookieToken = req.cookies.get("csrf-token")?.value;
  const cookieSecret = req.cookies.get("csrf-secret")?.value;

  if (!headerToken || !cookieToken) {
    return false;
  }

  // Constant-time-ish length & value match matching double-submit cookie pattern
  if (headerToken !== cookieToken) {
    return false;
  }

  if (cookieSecret && cookieSecret !== cookieToken) {
    return false;
  }

  return true;
}
