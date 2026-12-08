import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";

export async function GET(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    const [progress, attempts] = await Promise.all([
      prisma.studentProgress.findMany({
        where: { userId: principal.userId, organizationId: principal.organizationId },
        orderBy: { updatedAt: "desc" },
        include: {
          lesson: {
            select: {
              id: true,
              title: true,
              topic: { select: { id: true, title: true, subject: true, difficulty: true } }
            }
          }
        }
      }),
      prisma.assessmentAttempt.findMany({
        where: { studentId: principal.userId },
        orderBy: { startedAt: "desc" },
        take: 10,
        include: { assessment: { select: { title: true, passingScore: true } } }
      })
    ]);
    return jsonOk({ progress, attempts });
  } catch (err) {
    return jsonError(err);
  }
}
