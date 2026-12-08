import { NextRequest } from "next/server";
import { z } from "zod";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { adminPortalService } from "@/server/services/adminPortal.service";

const respondSchema = z.object({
  answer: z.string().min(2),
  promoteToKnowledge: z.boolean().optional()
});

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    const body = respondSchema.parse(await req.json());
    return jsonOk({
      response: await adminPortalService.respondToTeacherQuestion(principal, id, body)
    });
  } catch (err) {
    return jsonError(err);
  }
}
