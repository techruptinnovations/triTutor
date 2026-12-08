import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { resolvePrincipal, assertRoles } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    const { id } = await context.params;
    const jobs = await prisma.videoProcessingJob.findMany({
      where: { sourceVideoId: id, organizationId: principal.organizationId },
      orderBy: { createdAt: "desc" }
    });
    return jsonOk({ jobs, latestJob: jobs[0] ?? null });
  } catch (err) {
    return jsonError(err);
  }
}
