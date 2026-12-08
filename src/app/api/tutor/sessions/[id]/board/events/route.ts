import { NextRequest } from "next/server";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { aiOrchestratorService } from "@/server/services/aiOrchestrator.service";
import { whiteboardService } from "@/server/services/whiteboard.service";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    await aiOrchestratorService.getSessionDetail(principal, id);
    const after = Number(req.nextUrl.searchParams.get("after") || 0);
    return jsonOk({ events: await whiteboardService.getBoardEvents(id, after) });
  } catch (err) {
    return jsonError(err);
  }
}
