import { NextRequest } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { SESSION_COOKIE_NAME } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { authService } from "@/server/services/auth.service";

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  organizationName: z.string().optional(),
  organizationId: z.string().uuid().optional(),
  role: z.enum(["admin", "instructor", "student"]).optional()
});

export async function POST(req: NextRequest) {
  try {
    const body = registerSchema.parse(await req.json());
    const result = await authService.register(body);
    const res = jsonOk(result, 201);
    res.cookies.set(SESSION_COOKIE_NAME, result.token, {
      httpOnly: true,
      sameSite: "lax",
      secure: env.nodeEnv === "production",
      path: "/",
      maxAge: env.authTokenTtlSeconds
    });
    return res;
  } catch (err) {
    return jsonError(err);
  }
}
