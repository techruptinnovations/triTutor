import { NextRequest } from "next/server";
import { z } from "zod";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { voiceService } from "@/server/services/voice.service";

const audioTurnSchema = z.object({
  audioBase64: z.string().min(4),
  mimeType: z.string().optional()
});

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    const body = audioTurnSchema.parse(await req.json());
    return jsonOk(await voiceService.processAudioTurnFallback(principal, id, body));
  } catch (err) {
    return jsonError(err);
  }
}
