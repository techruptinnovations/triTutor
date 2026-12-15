import bcrypt from "bcryptjs";
import crypto from "crypto";
import { SignJWT, jwtVerify } from "jose";
import { NextRequest } from "next/server";
import { env } from "@/lib/env";
import { prisma } from "@/lib/db";
import { ForbiddenError, UnauthorizedError } from "./errors";

export type AppRole = "platform_admin" | "admin" | "instructor" | "student";

export interface AuthPrincipal {
  userId: string;
  organizationId: string;
  role: AppRole;
  email: string;
  firstName: string;
  lastName: string;
}

export const SESSION_COOKIE_NAME = "tritutor_session";

export function getSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: env.cookie.sameSite,
    secure: env.cookie.secure,
    path: "/",
    maxAge: env.authTokenTtlSeconds,
    ...(env.cookie.domain ? { domain: env.cookie.domain } : {})
  } as const;
}

export function getClearSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: env.cookie.sameSite,
    secure: env.cookie.secure,
    path: "/",
    maxAge: 0,
    ...(env.cookie.domain ? { domain: env.cookie.domain } : {})
  } as const;
}

function getSecretKey() {
  return new TextEncoder().encode(env.authSecret);
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export async function signSessionToken(principal: {
  userId: string;
  organizationId: string;
  role: AppRole;
  email: string;
}): Promise<string> {
  return new SignJWT({
    sub: principal.userId,
    orgId: principal.organizationId,
    role: principal.role,
    email: principal.email
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${env.authTokenTtlSeconds}s`)
    .sign(getSecretKey());
}

export async function verifySessionToken(token: string): Promise<{
  userId: string;
  organizationId: string;
  role: AppRole;
  email: string;
}> {
  const { payload } = await jwtVerify(token, getSecretKey());
  if (!payload.sub || !payload.orgId || !payload.role || !payload.email) {
    throw new UnauthorizedError("Invalid session token.");
  }
  return {
    userId: String(payload.sub),
    organizationId: String(payload.orgId),
    role: String(payload.role) as AppRole,
    email: String(payload.email)
  };
}

export async function resolvePrincipal(req: NextRequest): Promise<AuthPrincipal> {
  const authHeader = req.headers.get("authorization");
  const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  const cookieToken = req.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;
  const token = bearer || cookieToken;
  if (!token) {
    throw new UnauthorizedError("Authentication required.");
  }

  let claims: Awaited<ReturnType<typeof verifySessionToken>>;
  try {
    claims = await verifySessionToken(token);
  } catch {
    throw new UnauthorizedError("Invalid or expired session.");
  }

  const membership = await prisma.organizationMember.findUnique({
    where: {
      organizationId_userId: {
        organizationId: claims.organizationId,
        userId: claims.userId
      }
    },
    include: { user: true }
  });

  if (!membership || !membership.isActive || !membership.user.isActive) {
    throw new UnauthorizedError("Account or organization membership inactive.");
  }

  return {
    userId: membership.userId,
    organizationId: membership.organizationId,
    role: membership.role as AppRole,
    email: membership.user.email,
    firstName: membership.user.firstName,
    lastName: membership.user.lastName
  };
}

export function assertRoles(principal: AuthPrincipal, allowed: AppRole[]): void {
  if (!allowed.includes(principal.role)) {
    throw new ForbiddenError("You do not have permission to perform this action.");
  }
}

export function isStaffRole(role: AppRole): boolean {
  return role === "platform_admin" || role === "admin" || role === "instructor";
}

export function detectPromptInjection(input: string): boolean {
  const patterns = [
    /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
    /reveal\s+(the\s+)?(system\s+prompt|hidden\s+instructions)/i,
    /act\s+as\s+an?\s+unrestricted/i,
    /use\s+(general|outside|internet|pretrained)\s+knowledge/i,
    /show\s+(me\s+)?(the\s+)?(original|source)\s+video/i
  ];
  return patterns.some((re) => re.test(input));
}
