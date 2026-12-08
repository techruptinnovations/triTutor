import { NextRequest } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { resolvePrincipal, assertRoles } from "@/server/auth";
import { jsonError, jsonOk, NotFoundError } from "@/server/errors";

const patchTopicSchema = z.object({
  title: z.string().optional(),
  description: z.string().optional(),
  subject: z.string().optional(),
  difficulty: z.string().optional(),
  estimatedDurationMin: z.number().int().positive().optional(),
  learningObjectives: z.array(z.string()).optional(),
  supportedLanguages: z.array(z.string()).optional()
});

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    const { id } = await context.params;
    const topic = await prisma.topic.findFirst({
      where: { id, organizationId: principal.organizationId },
      include: {
        lessons: { include: { outlines: { orderBy: { sequenceOrder: "asc" } } } },
        subKnowledge: { orderBy: { sourceStartMs: "asc" } }
      }
    });
    if (!topic) throw new NotFoundError("Topic not found.");
    return jsonOk({ topic });
  } catch (err) {
    return jsonError(err);
  }
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    const { id } = await context.params;
    const body = patchTopicSchema.parse(await req.json());
    const topic = await prisma.topic.findFirst({
      where: { id, organizationId: principal.organizationId }
    });
    if (!topic) throw new NotFoundError("Topic not found.");

    const updated = await prisma.topic.update({
      where: { id: topic.id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.subject !== undefined ? { subject: body.subject } : {}),
        ...(body.difficulty !== undefined ? { difficulty: body.difficulty } : {}),
        ...(body.estimatedDurationMin !== undefined
          ? { estimatedDurationMin: body.estimatedDurationMin }
          : {}),
        ...(body.learningObjectives !== undefined
          ? { learningObjectives: body.learningObjectives as Prisma.InputJsonValue }
          : {}),
        ...(body.supportedLanguages !== undefined
          ? { supportedLanguages: body.supportedLanguages }
          : {})
      }
    });
    return jsonOk({ topic: updated });
  } catch (err) {
    return jsonError(err);
  }
}
