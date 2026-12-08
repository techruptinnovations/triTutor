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
    const updated = await prisma.tutorSession.update({
      where: { id },
      data: { status: "ended", endedAt: new Date() }
    });
    return jsonOk({ session: updated });
  } catch (err) {
    return jsonError(err);
  }
}
