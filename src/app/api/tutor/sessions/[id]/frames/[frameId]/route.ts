import { NextRequest, NextResponse } from "next/server";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, NotFoundError } from "@/server/errors";
import { aiOrchestratorService } from "@/server/services/aiOrchestrator.service";
import { frameAccessService } from "@/server/services/frameAccess.service";
import { getPrivateStorage } from "@/server/storage";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string; frameId: string }> }
) {
  try {
    const principal = await resolvePrincipal(req);
    const { id, frameId } = await context.params;
    const session = await aiOrchestratorService.getSessionDetail(principal, id);

    const frame = await frameAccessService.getAuthorizedFrameForTopic(
      principal.organizationId,
      session.topicId,
      frameId
    );
    if (!frame) {
      throw new NotFoundError("Approved video frame not found for this topic.");
    }

    const storage = getPrivateStorage();
    const head = await storage.headObject(frame.storageKey);
    if (!head.exists) {
      throw new NotFoundError("Frame image file not found in storage.");
    }

    const buf = await storage.getBuffer(frame.storageKey);
    const lowerKey = frame.storageKey.toLowerCase();
    const contentType = lowerKey.endsWith(".png") ? "image/png" : "image/jpeg";

    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, max-age=300"
      }
    });
  } catch (err) {
    return jsonError(err);
  }
}
