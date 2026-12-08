import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { adminPortalService } from "@/server/services/adminPortal.service";

const createQuestionSchema = z.object({
  topicId: z.string().uuid(),
  sessionId: z.string().uuid().optional(),
  question: z.string().min(3),
  abstentionReason: z.string().default("student_requested_instructor_help")
});

export async function GET(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    return jsonOk({ questions: await adminPortalService.listTeacherQuestions(principal) });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    const body = createQuestionSchema.parse(await req.json());
    const row = await prisma.teacherQuestion.create({
      data: {
        organizationId: principal.organizationId,
        studentId: principal.userId,
        topicId: body.topicId,
        sessionId: body.sessionId ?? null,
        question: body.question,
        abstentionReason: body.abstentionReason,
        status: "open"
      }
    });
    return jsonOk({ question: row }, 201);
  } catch (err) {
    return jsonError(err);
  }
}
