import { LessonPhase } from "@prisma/client";
import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { normalizeVisualEventsList } from "@/server/aiAdapters";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { aiOrchestratorService } from "@/server/services/aiOrchestrator.service";
import { whiteboardService } from "@/server/services/whiteboard.service";
import { VisualEventInput } from "@/shared/visualContract";

const drawSchema = z.object({
  clearBoard: z.boolean().optional(),
  phase: z
    .enum(["hook", "concept", "example_1", "example_2", "practice", "misconception", "recap"])
    .optional(),
  activeQuestion: z.string().optional(),
  visualEvents: z.array(z.unknown()).default([])
});

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    const session = await aiOrchestratorService.getSessionDetail(principal, id);
    const body = drawSchema.parse(await req.json());

    const normalized = normalizeVisualEventsList(body.visualEvents);
    if (body.visualEvents.length > 0 && normalized.length === 0) {
      logger.warn("board.draw_all_events_dropped", {
        sessionId: session.id,
        raw: JSON.stringify(body.visualEvents).slice(0, 500)
      });
    }

    const contentBlocks = normalized.filter((e) => e.type !== "clear_board" && e.type !== "remove_block");
    const eventsToAppend: VisualEventInput[] = [];

    // Only clear the board when there are actual new visual blocks to draw
    if (body.clearBoard && contentBlocks.length > 0 && !normalized.some((e) => e.type === "clear_board")) {
      eventsToAppend.push({ type: "clear_board", payload: { reason: "new_concept" } });
    }
    eventsToAppend.push(...normalized);

    if (body.activeQuestion?.trim() && !normalized.some((e) => e.type === "practice_question")) {
      eventsToAppend.push({
        type: "practice_question",
        payload: {
          blockId: "active-check",
          questionType: "comprehension",
          prompt: body.activeQuestion.trim(),
          options: []
        }
      });
    }

    const persisted = eventsToAppend.length
      ? await whiteboardService.appendEvents(session.id, eventsToAppend)
      : [];

    if (body.phase && session.state) {
      const phaseOrder: LessonPhase[] = [
        "hook",
        "concept",
        "example_1",
        "example_2",
        "practice",
        "misconception",
        "recap"
      ];
      const nextIdx = phaseOrder.indexOf(body.phase);
      const nextStep = Math.min(session.state.totalSteps, Math.max(1, nextIdx + 1));
      await prisma.tutorSessionState.update({
        where: { sessionId: session.id },
        data: { currentPhase: body.phase, currentStep: nextStep }
      });
    }

    return jsonOk({
      visualEvents: persisted,
      drawnCount: contentBlocks.length
    });
  } catch (err) {
    return jsonError(err);
  }
}
