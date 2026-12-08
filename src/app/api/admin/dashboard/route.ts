import { NextRequest } from "next/server";
import { resolvePrincipal } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { adminPortalService } from "@/server/services/adminPortal.service";

export async function GET(req: NextRequest) {
  try {
    const principal = await resolvePrincipal(req);
    return jsonOk(await adminPortalService.getDashboardMetrics(principal));
  } catch (err) {
    return jsonError(err);
  }
}
