import { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk } from "@/server/errors";
import { authService } from "@/server/services/auth.service";

const forgotSchema = z.object({ email: z.string().email() });

export async function POST(req: NextRequest) {
  try {
    const body = forgotSchema.parse(await req.json());
    return jsonOk(await authService.requestPasswordReset(body.email));
  } catch (err) {
    return jsonError(err);
  }
}
