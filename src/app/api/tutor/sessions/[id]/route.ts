import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { aiOrchestratorService } from "@/server/services/aiOrchestrator.service";

const patchSessionSchema = z.object({
  status: z.enum(["active", "paused"])
});

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    return jsonOk({ session: await aiOrchestratorService.getSessionDetail(principal, id) });
  } catch (err) {
    return jsonError(err);
  }
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    const existing = await aiOrchestratorService.getSessionDetail(principal, id);
    if (existing.status === "ended") {
      return jsonOk({ session: existing });
    }
    const body = patchSessionSchema.parse(await req.json());
    const updated = await prisma.tutorSession.update({
      where: { id: existing.id },
      data: {
        status: body.status,
        pausedAt: body.status === "paused" ? new Date() : null,
        lastActiveAt: new Date()
      }
    });
    return jsonOk({ session: updated });
  } catch (err) {
    return jsonError(err);
  }
}
