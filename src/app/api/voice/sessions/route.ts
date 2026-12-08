import { NextRequest } from "next/server";
import { z } from "zod";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { voiceService } from "@/server/services/voice.service";

const createVoiceSchema = z.object({
  tutorSessionId: z.string().uuid(),
  voiceName: z.string().optional(),
  language: z.string().optional(),
  speed: z.number().min(0.75).max(1.5).optional(),
  provider: z.string().optional()
});

export async function POST(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    const body = createVoiceSchema.parse(await req.json());
    return jsonOk({ voiceSession: await voiceService.createVoiceSession(principal, body) }, 201);
  } catch (err) {
    return jsonError(err);
  }
}
