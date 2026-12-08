import { NextRequest } from "next/server";
import { z } from "zod";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { knowledgeService } from "@/server/services/knowledge.service";

const updateSchema = z.object({
  title: z.string().optional(),
  subtopicLabel: z.string().nullable().optional(),
  topicId: z.string().uuid().nullable().optional(),
  explanation: z.string().optional(),
  content: z.string().optional(),
  parameterNames: z.array(z.string()).optional(),
  parameterValues: z.unknown().optional(),
  expectedOutcome: z.string().nullable().optional(),
  notes: z.string().optional()
});

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    return jsonOk(await knowledgeService.getKnowledgeDetail(principal, id));
  } catch (err) {
    return jsonError(err);
  }
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    const body = updateSchema.parse(await req.json());
    return jsonOk({ record: await knowledgeService.updateKnowledge(principal, id, body) });
  } catch (err) {
    return jsonError(err);
  }
}
