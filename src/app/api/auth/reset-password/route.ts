import { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk } from "@/server/errors";
import { authService } from "@/server/services/auth.service";

const resetSchema = z.object({ token: z.string().min(8), newPassword: z.string().min(8) });

export async function POST(req: NextRequest) {
  try {
    const body = resetSchema.parse(await req.json());
    return jsonOk(await authService.resetPassword(body.token, body.newPassword));
  } catch (err) {
    return jsonError(err);
  }
}
