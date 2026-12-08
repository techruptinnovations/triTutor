import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";

export async function GET(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    const sessions = await prisma.tutorSession.findMany({
      where: { studentId: principal.userId, organizationId: principal.organizationId },
      orderBy: { lastActiveAt: "desc" },
      include: {
        topic: { select: { id: true, title: true, subject: true, difficulty: true } },
        state: true,
        _count: { select: { messages: true, turns: true } }
      }
    });
    return jsonOk({ sessions });
  } catch (err) {
    return jsonError(err);
  }
}
