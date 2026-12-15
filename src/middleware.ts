import { NextRequest, NextResponse } from "next/server";

function parseAllowedOrigins(): string[] {
  return (process.env.CORS_ALLOWED_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

function isOriginAllowed(origin: string, allowed: string[]): boolean {
  if (allowed.length === 0) return false;
  const normalized = origin.replace(/\/+$/, "");
  for (const pattern of allowed) {
    if (pattern === "*" || pattern === normalized) return true;
    if (pattern.includes("*")) {
      const escaped = pattern
        .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
        .replace(/\*/g, "[^/]+");
      if (new RegExp(`^${escaped}$`, "i").test(normalized)) {
        return true;
      }
    }
  }
  return false;
}

function applyCorsHeaders(headers: Headers, origin: string) {
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With");
  headers.set("Access-Control-Max-Age", "86400");
  headers.set("Vary", "Origin");
}

export function middleware(req: NextRequest) {
  const origin = req.headers.get("origin");
  const allowed = parseAllowedOrigins();
  const originAllowed = Boolean(origin && isOriginAllowed(origin, allowed));

  if (req.method === "OPTIONS") {
    const headers = new Headers();
    if (origin && originAllowed) {
      applyCorsHeaders(headers, origin);
    }
    return new NextResponse(null, { status: 204, headers });
  }

  const res = NextResponse.next();
  if (origin && originAllowed) {
    applyCorsHeaders(res.headers, origin);
  }
  return res;
}

export const config = {
  matcher: "/api/:path*"
};
