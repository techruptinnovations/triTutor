import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { aiOrchestratorService } from "@/server/services/aiOrchestrator.service";

const createSessionSchema = z.object({
  topicId: z.string().uuid(),
  lessonId: z.string().uuid().optional(),
  mode: z.enum(["voice", "text", "voice_and_text"]).optional(),
  language: z.string().optional(),
  pace: z.string().optional(),
  teachingStyle: z.string().optional()
});

export async function GET(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    const sessions = await prisma.tutorSession.findMany({
      where: { organizationId: principal.organizationId, studentId: principal.userId },
      orderBy: { lastActiveAt: "desc" },
      include: { topic: { select: { title: true, subject: true } }, state: true }
    });
    return jsonOk({ sessions });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    const body = createSessionSchema.parse(await req.json());
    return jsonOk({ session: await aiOrchestratorService.createSession(principal, body) }, 201);
  } catch (err) {
    return jsonError(err);
  }
}
