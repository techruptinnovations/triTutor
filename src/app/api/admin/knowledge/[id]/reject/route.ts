import { NextRequest } from "next/server";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { knowledgeService } from "@/server/services/knowledge.service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    return jsonOk({
      record: await knowledgeService.reviewDecision(principal, id, "rejected", body?.notes)
    });
  } catch (err) {
    return jsonError(err);
  }
}
