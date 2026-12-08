import { NextRequest } from "next/server";
import { z } from "zod";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { adminPortalService } from "@/server/services/adminPortal.service";

const addStudentSchema = z.object({
  email: z.string().email(),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  password: z.string().optional()
});

export async function GET(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    return jsonOk({
      organizationId: principal.organizationId,
      students: await adminPortalService.listStudentsAndProgress(principal)
    });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    const body = addStudentSchema.parse(await req.json());
    const result = await adminPortalService.addStudentToOrganization(principal, body);
    return jsonOk({ student: result }, 201);
  } catch (err) {
    return jsonError(err);
  }
}
