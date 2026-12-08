import { NextRequest } from "next/server";
import { z } from "zod";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { topicService } from "@/server/services/topic.service";

const createTopicSchema = z.object({
  title: z.string().min(2).max(200),
  description: z.string().optional(),
  subject: z.string().min(1),
  difficulty: z.string().optional(),
  estimatedDurationMin: z.number().int().positive().optional(),
  supportedLanguages: z.array(z.string()).optional(),
  learningObjectives: z.array(z.string()).optional(),
  prerequisites: z.array(z.string()).optional(),
  knowledgeRecordIds: z.array(z.string().uuid()).optional()
});

export async function GET(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    return jsonOk({ topics: await topicService.listTopicsAdmin(principal) });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    const body = createTopicSchema.parse(await req.json());
    return jsonOk(await topicService.createTopic(principal, body), 201);
  } catch (err) {
    return jsonError(err);
  }
}
