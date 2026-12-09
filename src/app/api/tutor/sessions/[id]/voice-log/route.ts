import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { aiOrchestratorService } from "@/server/services/aiOrchestrator.service";

const voiceLogSchema = z.object({
  studentText: z.string().optional(),
  tutorText: z.string().optional(),
  escalateQuestion: z.string().optional()
});

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    const session = await aiOrchestratorService.getSessionDetail(principal, id);
    const body = voiceLogSchema.parse(await req.json());

    const creates = [];
    if (body.studentText?.trim()) {
      creates.push(
        prisma.tutorMessage.create({
          data: { sessionId: session.id, role: "student", content: body.studentText.trim() }
        })
      );
    }
    if (body.tutorText?.trim()) {
      creates.push(
        prisma.tutorMessage.create({
          data: {
            sessionId: session.id,
            role: "tutor",
            content: body.tutorText.trim(),
            abstained: Boolean(body.escalateQuestion)
          }
        })
      );
    }
    if (body.escalateQuestion?.trim()) {
      creates.push(
        prisma.teacherQuestion.create({
          data: {
            organizationId: principal.organizationId,
            topicId: session.topicId,
            sessionId: session.id,
            studentId: principal.userId,
            question: body.escalateQuestion.trim(),
            abstentionReason: "insufficient_approved_evidence",
            status: "open"
          }
        })
      );
    }

    if (creates.length > 0) {
      await prisma.$transaction([
        ...creates,
        prisma.tutorSession.update({
          where: { id: session.id },
          data: { lastActiveAt: new Date() }
        })
      ]);
    }

    return jsonOk({ logged: true });
  } catch (err) {
    return jsonError(err);
  }
}
