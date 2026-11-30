import { NextRequest, NextResponse } from "next/server";

function generateToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  // Base64url encoding without padding (32 chars like PDFtion)
  let str = "";
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function middleware(req: NextRequest) {
  const res = NextResponse.next();

  const existingToken = req.cookies.get("csrf-token")?.value;
  const existingSecret = req.cookies.get("csrf-secret")?.value;

  if (!existingToken || !existingSecret || existingToken !== existingSecret) {
    const token = generateToken();
    const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const isSecure = forwardedProto === "https" || req.nextUrl.protocol === "https:";
    res.cookies.set("csrf-secret", token, {
      path: "/",
      httpOnly: true,
      sameSite: "strict",
      secure: isSecure,
    });
    res.cookies.set("csrf-token", token, {
      path: "/",
      httpOnly: false,
      sameSite: "strict",
      secure: isSecure,
    });
  }

  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|pdf\\.worker\\.min\\.mjs).*)"],
};
