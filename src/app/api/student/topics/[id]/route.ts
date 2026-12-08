import { NextRequest } from "next/server";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { topicService } from "@/server/services/topic.service";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    return jsonOk({ topic: await topicService.getStudentTopicDetail(principal, id) });
  } catch (err) {
    return jsonError(err);
  }
}
