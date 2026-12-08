import crypto from "crypto";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import {
  AppRole,
  hashPassword,
  sha256,
  signSessionToken,
  verifyPassword
} from "@/server/auth";
import { ConflictError, NotFoundError, UnauthorizedError } from "@/server/errors";

export const authService = {
  async register(input: {
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    organizationName?: string;
    organizationId?: string;
    role?: AppRole;
  }) {
    const email = input.email.trim().toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictError("An account with this email already exists.");
    }

    const passwordHash = await hashPassword(input.password);
    const desiredRole: AppRole = input.role ?? "admin";

    const result = await prisma.$transaction(async (tx) => {
      let orgId = input.organizationId;
      if (!orgId) {
        const orgName = input.organizationName?.trim() || `${input.firstName}'s Workspace`;
        const slug = `${orgName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")}-${Date.now().toString().slice(-4)}`;
        const org = await tx.organization.create({
          data: { name: orgName, slug }
        });
        orgId = org.id;
      }

      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          firstName: input.firstName.trim(),
          lastName: input.lastName.trim()
        }
      });

      const membership = await tx.organizationMember.create({
        data: {
          organizationId: orgId,
          userId: user.id,
          role: desiredRole
        }
      });

      if (desiredRole === "student") {
        await tx.studentProfile.create({ data: { userId: user.id } });
        await tx.studentPreference.create({ data: { userId: user.id } });
      }

      return { user, membership, organizationId: orgId };
    });

    const token = await signSessionToken({
      userId: result.user.id,
      organizationId: result.organizationId,
      role: result.membership.role as AppRole,
      email: result.user.email
    });

    return {
      token,
      user: {
        id: result.user.id,
        email: result.user.email,
        firstName: result.user.firstName,
        lastName: result.user.lastName,
        role: result.membership.role,
        organizationId: result.organizationId
      }
    };
  },

  async login(input: { email: string; password: string }) {
    const email = input.email.trim().toLowerCase();
    const user = await prisma.user.findUnique({
      where: { email },
      include: { memberships: { where: { isActive: true }, take: 1 } }
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedError("Invalid email or password.");
    }
    const valid = await verifyPassword(input.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedError("Invalid email or password.");
    }
    const membership = user.memberships[0];
    if (!membership) {
      throw new UnauthorizedError("No active organization membership found.");
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() }
    });

    const token = await signSessionToken({
      userId: user.id,
      organizationId: membership.organizationId,
      role: membership.role as AppRole,
      email: user.email
    });

    return {
      token,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: membership.role as AppRole,
        organizationId: membership.organizationId
      }
    };
  },

  async requestPasswordReset(emailRaw: string) {
    const email = emailRaw.trim().toLowerCase();
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return { sent: true };
    }
    const rawToken = crypto.randomBytes(24).toString("hex");
    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        email,
        tokenHash: sha256(rawToken),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000)
      }
    });
    return {
      sent: true,
      ...(env.nodeEnv !== "production" ? { devResetToken: rawToken } : {})
    };
  },

  async resetPassword(token: string, newPassword: string) {
    const row = await prisma.passwordResetToken.findUnique({
      where: { tokenHash: sha256(token) }
    });
    if (!row || row.usedAt || row.expiresAt.getTime() < Date.now()) {
      throw new NotFoundError("Reset token is invalid or expired.");
    }
    const passwordHash = await hashPassword(newPassword);
    await prisma.$transaction([
      prisma.user.update({ where: { id: row.userId }, data: { passwordHash } }),
      prisma.passwordResetToken.update({ where: { id: row.id }, data: { usedAt: new Date() } })
    ]);
    return { reset: true };
  }
};
