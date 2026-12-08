import { NextRequest } from "next/server";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { voiceService } from "@/server/services/voice.service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    return jsonOk(await voiceService.recordVoiceEvent(principal, id, "ended", "session.ended"));
  } catch (err) {
    return jsonError(err);
  }
}
