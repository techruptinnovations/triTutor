import { NextRequest } from "next/server";
import { z } from "zod";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { assessmentService } from "@/server/services/assessment.service";

const chapterActivitySchema = z.object({
  chapterNumber: z.number().int().positive().optional(),
  chapterTitle: z.string().optional(),
  knowledgeRecordIds: z.array(z.string()).optional(),
  activityType: z.enum(["mcq_quiz", "scenario_check", "step_order", "diagnostic_mcq"]).optional()
});

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    const body = chapterActivitySchema.parse(await req.json().catch(() => ({})));
    return jsonOk(await assessmentService.startChapterActivity(principal, id, body), 201);
  } catch (err) {
    return jsonError(err);
  }
}
