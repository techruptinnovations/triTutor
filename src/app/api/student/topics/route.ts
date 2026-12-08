import { NextRequest } from "next/server";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { topicService } from "@/server/services/topic.service";

export async function GET(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    const sp = req.nextUrl.searchParams;
    const topics = await topicService.listPublishedTopicsForStudent(principal, {
      search: sp.get("search") || undefined,
      subject: sp.get("subject") || undefined,
      difficulty: sp.get("difficulty") || undefined,
      language: sp.get("language") || undefined
    });
    return jsonOk({ topics });
  } catch (err) {
    return jsonError(err);
  }
}
