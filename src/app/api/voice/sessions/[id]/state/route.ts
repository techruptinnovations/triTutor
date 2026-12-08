import { NextRequest } from "next/server";
import { z } from "zod";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { voiceService } from "@/server/services/voice.service";

const stateSchema = z.object({
  state: z.enum([
    "idle",
    "connecting",
    "listening",
    "processing",
    "speaking",
    "interrupted",
    "reconnecting",
    "ended",
    "failed"
  ]),
  eventType: z.string().default("state_changed"),
  audioDurationDeltaSec: z.number().nonnegative().optional()
});

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    const body = stateSchema.parse(await req.json());
    return jsonOk(
      await voiceService.recordVoiceEvent(
        principal,
        id,
        body.state,
        body.eventType,
        {},
        body.audioDurationDeltaSec ?? 0
      )
    );
  } catch (err) {
    return jsonError(err);
  }
}
