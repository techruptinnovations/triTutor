import { NextRequest } from "next/server";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { videoIngestionService } from "@/server/services/videoIngestion.service";

export async function GET(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    return jsonOk({ videos: await videoIngestionService.listVideos(principal) });
  } catch (err) {
    return jsonError(err);
  }
}
