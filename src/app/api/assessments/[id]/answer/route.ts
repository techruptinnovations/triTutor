import { NextRequest } from "next/server";
import { z } from "zod";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { assessmentService } from "@/server/services/assessment.service";

const answerSchema = z.object({
  questionId: z.string().uuid(),
  response: z.string().min(1)
});

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    const body = answerSchema.parse(await req.json());
    return jsonOk(await assessmentService.answerQuestion(principal, id, body));
  } catch (err) {
    return jsonError(err);
  }
}
