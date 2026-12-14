import { NextRequest } from "next/server";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { activityService } from "@/server/services/activity.service";

export async function GET(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    const topicId = req.nextUrl.searchParams.get("topicId") || undefined;
    return jsonOk(await activityService.getStudentActivities(principal, topicId));
  } catch (err) {
    return jsonError(err);
  }
}
