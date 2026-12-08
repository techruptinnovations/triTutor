import { NextRequest } from "next/server";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { videoIngestionService } from "@/server/services/videoIngestion.service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const job = await videoIngestionService.enqueueProcessing(principal, id, body?.idempotencyKey);
    return jsonOk({ job }, 201);
  } catch (err) {
    return jsonError(err);
  }
}
