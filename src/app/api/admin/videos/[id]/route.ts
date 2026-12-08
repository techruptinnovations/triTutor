import { NextRequest } from "next/server";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { videoIngestionService } from "@/server/services/videoIngestion.service";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    return jsonOk(await videoIngestionService.getVideoDetail(principal, id));
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    return jsonOk(await videoIngestionService.deleteVideo(principal, id));
  } catch (err) {
    return jsonError(err);
  }
}
