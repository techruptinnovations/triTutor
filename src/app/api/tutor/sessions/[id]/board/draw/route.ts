import { LessonPhase } from "@prisma/client";
import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";
import { normalizeVisualEventsList } from "@/server/aiAdapters";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { aiOrchestratorService } from "@/server/services/aiOrchestrator.service";
import {
  buildSessionFrameUrl,
  classifyFrameKind,
  frameAccessService
} from "@/server/services/frameAccess.service";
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

    const topicFrames = await frameAccessService.listApprovedFramesForTopic(
      principal.organizationId,
      session.topicId
    );
    const preferredFrames = frameAccessService.filterPreferredFrames(topicFrames);
    const frameById = new Map(topicFrames.map((f) => [f.id, f]));

    // Authorize & hydrate image_reference events; swap video_call/blank frames to real software/slide frames when available
    const hydrated: VisualEventInput[] = [];
    for (const evt of normalized) {
      if (evt.type === "image_reference") {
        let frame = frameById.get(evt.payload.frameId);
        if (!frame) continue;
        const kind = classifyFrameKind(frame);
        if ((kind === "video_call" || kind === "blank") && preferredFrames.length > 0) {
          const better = await frameAccessService.findBestFrameForExampleText(
            principal.organizationId,
            session.topicId,
            evt.payload.caption || "software interface"
          );
          if (better) frame = better;
        }
        hydrated.push({
          type: "image_reference",
          payload: {
            ...evt.payload,
            frameId: frame.id,
            signedUrl: buildSessionFrameUrl(session.id, frame.id),
            timestampMs: frame.timestampMs,
            detectedSoftware: frame.detectedSoftware,
            caption: evt.payload.caption || frame.visionSummary || "Video Software Frame"
          }
        });
      } else if (evt.type === "study_material") {
        hydrated.push({
          type: "study_material",
          payload: {
            ...evt.payload,
            sessionId: session.id,
            topicId: session.topicId
          }
        });
      } else {
        hydrated.push(evt);
      }
    }

    const isExampleTurn =
      body.phase === "example_1" ||
      body.phase === "example_2" ||
      hydrated.some((e) => e.type === "example");

    let finalEvents = hydrated;
    let forceFrameOnly = false;

    if (isExampleTurn) {
      const existingFrameEvents = hydrated.filter((e) => e.type === "image_reference");
      if (existingFrameEvents.length > 0) {
        finalEvents = existingFrameEvents;
        forceFrameOnly = true;
      } else if (topicFrames.length > 0) {
        const searchHint = hydrated
          .map((e) => JSON.stringify(e.payload))
          .join(" ");
        const matched = await frameAccessService.findBestFrameForExampleText(
          principal.organizationId,
          session.topicId,
          searchHint
        );
        if (matched) {
          const exampleHeading = hydrated.find((e) => e.type === "heading" || e.type === "example");
          const captionFromHeading =
            exampleHeading?.type === "heading"
              ? exampleHeading.payload.text
              : exampleHeading?.type === "example"
                ? exampleHeading.payload.title
                : undefined;
          finalEvents = [
            {
              type: "image_reference",
              payload: {
                frameId: matched.id,
                signedUrl: buildSessionFrameUrl(session.id, matched.id),
                timestampMs: matched.timestampMs,
                detectedSoftware: matched.detectedSoftware,
                caption: captionFromHeading || matched.visionSummary || "Video Software Frame",
                annotations: []
              }
            }
          ];
          forceFrameOnly = true;
        }
      }
    }

    const contentBlocks = finalEvents.filter((e) => e.type !== "clear_board" && e.type !== "remove_block");
    const eventsToAppend: VisualEventInput[] = [];

    // Only clear the board when there are actual new visual blocks to draw
    if ((body.clearBoard || forceFrameOnly) && contentBlocks.length > 0 && !finalEvents.some((e) => e.type === "clear_board")) {
      eventsToAppend.push({
        type: "clear_board",
        payload: { reason: forceFrameOnly ? "example_frame" : "new_concept" }
      });
    }
    eventsToAppend.push(...finalEvents);

    if (!forceFrameOnly && body.activeQuestion?.trim() && !finalEvents.some((e) => e.type === "practice_question")) {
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
