import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { aiOrchestratorService } from "@/server/services/aiOrchestrator.service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    await aiOrchestratorService.getSessionDetail(principal, id);

    const latestTurn = await prisma.tutorTurn.findFirst({
      where: { sessionId: id },
      orderBy: { turnNumber: "desc" }
    });
    if (latestTurn) {
      await prisma.tutorTurn.update({ where: { id: latestTurn.id }, data: { interrupted: true } });
    }
    return jsonOk({ interrupted: true, sessionId: id });
  } catch (err) {
    return jsonError(err);
  }
}
