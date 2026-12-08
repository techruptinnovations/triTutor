import { NextRequest } from "next/server";
import { z } from "zod";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { knowledgeService } from "@/server/services/knowledge.service";

const mergeSchema = z.object({
  primaryId: z.string().uuid(),
  duplicateId: z.string().uuid()
});

export async function POST(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    const body = mergeSchema.parse(await req.json());
    return jsonOk({ record: await knowledgeService.mergeRecords(principal, body.primaryId, body.duplicateId) });
  } catch (err) {
    return jsonError(err);
  }
}
