import { NextRequest } from "next/server";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { assessmentService } from "@/server/services/assessment.service";

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    return jsonOk(await assessmentService.submitAttempt(principal, id));
  } catch (err) {
    return jsonError(err);
  }
}
