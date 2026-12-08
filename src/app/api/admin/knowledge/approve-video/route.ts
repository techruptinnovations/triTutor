import { NextRequest } from "next/server";
import { z } from "zod";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { knowledgeService } from "@/server/services/knowledge.service";

const approveVideoSchema = z.object({
  sourceVideoId: z.string().uuid()
});

export async function POST(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    const body = approveVideoSchema.parse(await req.json());
    const result = await knowledgeService.approveAllForVideo(principal, body.sourceVideoId);
    return jsonOk(result);
  } catch (err) {
    return jsonError(err);
  }
}
