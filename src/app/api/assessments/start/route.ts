import { NextRequest } from "next/server";
import { z } from "zod";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { assessmentService } from "@/server/services/assessment.service";

const startSchema = z.object({
  lessonId: z.string().uuid(),
  sessionId: z.string().uuid().optional()
});

export async function POST(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    const body = startSchema.parse(await req.json());
    return jsonOk(await assessmentService.startForLesson(principal, body.lessonId, body.sessionId), 201);
  } catch (err) {
    return jsonError(err);
  }
}
