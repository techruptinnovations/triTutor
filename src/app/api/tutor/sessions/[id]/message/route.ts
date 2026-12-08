import { NextRequest } from "next/server";
import { z } from "zod";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { aiOrchestratorService } from "@/server/services/aiOrchestrator.service";

const turnSchema = z.object({
  text: z.string().min(1),
  inputMode: z.enum(["voice", "text"]).optional(),
  actionHint: z.enum(["repeat", "simpler", "practice", "next"]).optional()
});

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    const body = turnSchema.parse(await req.json());
    return jsonOk(await aiOrchestratorService.handleStudentTurn(principal, id, body));
  } catch (err) {
    return jsonError(err);
  }
}
