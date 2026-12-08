import { NextRequest } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { SESSION_COOKIE_NAME } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { authService } from "@/server/services/auth.service";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

export async function POST(req: NextRequest) {
  try {
    const body = loginSchema.parse(await req.json());
    const result = await authService.login(body);
    const res = jsonOk(result, 200);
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
