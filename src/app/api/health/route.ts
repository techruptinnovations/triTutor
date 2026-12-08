import { prisma } from "@/lib/db";
import { aiAdapters } from "@/server/aiAdapters";
import { jsonOk } from "@/server/errors";

export async function GET() {
  let dbHealthy = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbHealthy = true;
  } catch {
    dbHealthy = false;
  }
  return jsonOk({
    service: "framewise",
    status: dbHealthy ? "healthy" : "degraded",
    database: dbHealthy,
    providers: aiAdapters.isConfigured(),
    timestamp: new Date().toISOString()
  });
}
