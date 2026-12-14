import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { resolvePrincipal } from "@/server/auth";
import { jsonError } from "@/server/errors";
import { aiOrchestratorService } from "@/server/services/aiOrchestrator.service";
import { studyMaterialService } from "@/server/services/studyMaterial.service";

const formatSchema = z.enum(["notes", "handout", "slides"]).default("notes");

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const principal = await resolvePrincipal(req);
    const { id } = await context.params;
    const format = formatSchema.parse(req.nextUrl.searchParams.get("format") ?? "notes");

    const session = await aiOrchestratorService.getSessionDetail(principal, id);
    const sessionNotes = session.messages.map((m) => ({
      role: m.role,
      content: m.content
    }));
    const bundle = await studyMaterialService.buildTopicBundle(
      principal,
      session.topicId,
      format !== "notes",
      sessionNotes
    );
    const out = studyMaterialService.formatMaterial(bundle, format);

    return new NextResponse(out.body, {
      status: 200,
      headers: {
        "Content-Type": out.contentType,
        "Content-Disposition": `attachment; filename="${out.filename}"`,
        "Cache-Control": "private, no-store"
      }
    });
  } catch (err) {
    return jsonError(err);
  }
}
