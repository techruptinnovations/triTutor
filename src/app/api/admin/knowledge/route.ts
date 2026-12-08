import { NextRequest } from "next/server";
import { z } from "zod";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { knowledgeService } from "@/server/services/knowledge.service";

const createManualSchema = z.object({
  sourceVideoId: z.string().uuid(),
  topicId: z.string().uuid().optional(),
  knowledgeType: z.string().default("concept"),
  title: z.string().min(1),
  subtopicLabel: z.string().optional(),
  explanation: z.string().min(1),
  content: z.string().min(1)
});

export async function GET(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    const { searchParams } = req.nextUrl;
    const records = await knowledgeService.listKnowledge(principal, {
      topicId: searchParams.get("topicId") || undefined,
      sourceVideoId: searchParams.get("sourceVideoId") || undefined,
      reviewStatus: searchParams.get("reviewStatus") || undefined,
      search: searchParams.get("search") || undefined
    });
    return jsonOk({ records });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    const body = createManualSchema.parse(await req.json());
    const record = await knowledgeService.createManualKnowledge(principal, body);
    return jsonOk({ record }, 201);
  } catch (err) {
    return jsonError(err);
  }
}
