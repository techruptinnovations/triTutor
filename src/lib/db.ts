import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  framewisePrisma?: PrismaClient;
};

export const prisma =
  globalForPrisma.framewisePrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"]
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.framewisePrisma = prisma;
}
