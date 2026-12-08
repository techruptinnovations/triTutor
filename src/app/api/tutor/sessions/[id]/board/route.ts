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
    return jsonOk({ board: await whiteboardService.getBoardState(id) });
  } catch (err) {
    return jsonError(err);
  }
}
