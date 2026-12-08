import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";

const prefSchema = z.object({
  pace: z.enum(["slow", "normal", "fast"]).optional(),
  voiceName: z.string().min(1).optional(),
  language: z.string().min(2).max(16).optional(),
  teachingStyle: z.enum(["beginner_friendly", "balanced", "detailed", "practical"]).optional(),
  interactionMode: z.enum(["voice", "text", "voice_and_text"]).optional(),
  explanationFocus: z
    .enum(["more_examples", "more_diagrams", "step_by_step", "more_practice"])
    .optional()
});

export async function GET(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    const prefs = await prisma.studentPreference.upsert({
      where: { userId: principal.userId },
      update: {},
      create: { userId: principal.userId }
    });
    return jsonOk({ preferences: prefs });
  } catch (err) {
    return jsonError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    const body = prefSchema.parse(await req.json());
    const prefs = await prisma.studentPreference.upsert({
      where: { userId: principal.userId },
      update: body,
      create: { userId: principal.userId, ...body }
    });
    return jsonOk({ preferences: prefs });
  } catch (err) {
    return jsonError(err);
  }
}
