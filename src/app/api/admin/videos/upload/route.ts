import { NextRequest } from "next/server";
import { z } from "zod";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { videoIngestionService } from "@/server/services/videoIngestion.service";

const uploadSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().optional(),
  subject: z.string().min(1).max(120),
  softwareDomain: z.string().optional(),
  language: z.string().optional(),
  difficulty: z.string().optional(),
  tags: z.array(z.string()).optional(),
  topicId: z.string().uuid().optional(),
  originalFilename: z.string().min(1),
  mimeType: z.string().default("video/mp4"),
  sizeBytes: z.number().int().positive()
});

export async function POST(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    const body = uploadSchema.parse(await req.json());
    return jsonOk(await videoIngestionService.initUpload(principal, body), 201);
  } catch (err) {
    return jsonError(err);
  }
}
